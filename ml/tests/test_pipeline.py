"""Edge-case tests for the ML pipeline.

    ml\\.venv\\Scripts\\python -m unittest discover -s ml/tests -v

The evaluate/labels tests need nothing but Python. The model tests (marked
"models") run BirdNET / SpeciesNet on ml/samples and are skipped if those
libraries or the sample files are missing.
"""
import csv
import importlib.util
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ML = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ML))
from labels import best_key, canonical  # noqa: E402

PY = sys.executable


def run(script, *args):
    return subprocess.run([PY, str(ML / script), *map(str, args)], capture_output=True, text=True,
                          stdin=subprocess.DEVNULL, timeout=1800)


def write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding='utf-8')
    return path


PRED_HEADER = 'file,source,start_s,end_s,label,species_key,common_name,confidence\n'


class Labels(unittest.TestCase):
    def test_same_species_many_spellings(self):
        for name in ['nlt', 'Nilgiri Laughingthrush', 'nilgiri_laughingthrush', 'Montecincla cachinnans',
                     'MONTECINCLA CACHINNANS ', 'Nilgiri-laughingthrush', 'Trochalopteron cachinnans',
                     'Montecincla cachinnans_Nilgiri Laughingthrush']:
            self.assertEqual(canonical(name), 'nlt', name)

    def test_non_animal_synonyms(self):
        for name in ['empty', 'Blank', 'none', 'False trigger']:
            self.assertEqual(canonical(name), 'blank', name)
        self.assertEqual(canonical('person'), 'human')

    def test_unknown_species_falls_back_to_name(self):
        self.assertEqual(canonical('Loxodonta africana'), 'loxodonta africana')
        self.assertEqual(best_key('Loxodonta africana', 'African Elephant'), 'loxodonta africana')
        self.assertEqual(best_key('', 'Sambar'), 'sambar')

    def test_birdnet_gaps_for_nilgiri_endemics(self):
        from labels import ALWAYS_ALLOW, BIRDNET_PROXIES
        self.assertEqual(BIRDNET_PROXIES['Montecincla fairbanki'], 'nlt')
        for sci in ['Eumyias albicaudatus', 'Sholicola albiventris', 'Montecincla fairbanki']:
            self.assertIn(sci, ALWAYS_ALLOW)
        self.assertEqual(canonical('Engine'), 'noise')
        self.assertEqual(canonical('Human vocal'), 'noise')

    def test_unicode_and_blank(self):
        self.assertEqual(canonical('  '), '')
        canonical('Nilgiri pipit — Anthus')  # must not raise


class Evaluate(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())

    def score(self, truth_text, pred_text, *extra):
        t = write(self.tmp / 'truth.csv', truth_text)
        p = write(self.tmp / 'pred.csv', pred_text)
        j = self.tmp / 'r.json'
        r = run('evaluate.py', '--pred', p, '--truth', t, '--json', j, *extra)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        return json.loads(j.read_text()), r.stdout

    def test_perfect(self):
        rep, _ = self.score('file,label\na.wav,nlt\nb.wav,sambar\n',
                            PRED_HEADER + 'a.wav,audio,0,3,x,nlt,x,0.9\nb.jpg,image,,,x,sambar,x,0.8\n'
                            .replace('b.jpg', 'b.wav'), '--cut', '0.5')
        self.assertEqual((rep['precision'], rep['recall']), (1.0, 1.0))

    def test_hand_checked_numbers(self):
        # at 0.5: a TP; b: mwt TP, nlp missed (pfp 0.4 below cut); c: nwp 0.6 is a false positive
        rep, out = self.score('file,label\na.wav,nlt\nb.wav,nlp;mwt\nc.wav,\n',
                              PRED_HEADER + 'a.wav,a,,,x,nlt,x,0.9\nb.wav,a,,,x,pfp,x,0.4\n'
                              'b.wav,a,,,x,mwt,x,0.8\nc.wav,a,,,x,nwp,x,0.6\n', '--cut', '0.5')
        self.assertEqual(rep['counts'], {'tp': 2, 'fp': 1, 'fn': 1})
        self.assertAlmostEqual(rep['precision'], 2 / 3)
        self.assertIn('nlp -> (missed)', out)

    def test_odd_columns_bom_and_semicolon_delimiter(self):
        rep, _ = self.score('\ufeffImage_ID;Category\nA.JPG;Sambar\n',
                            PRED_HEADER + 'a.jpg,image,,,Rusa unicolor,sambar,sambar,0.9\n', '--cut', '0.5')
        self.assertEqual(rep['counts'].get('tp'), 1)

    def test_paths_differ_backslashes_and_case(self):
        rep, out = self.score('filename,species\nC:\\data\\Test\\Clip_01.WAV,Nilgiri pipit\n',
                              PRED_HEADER + 'sub/clip_01.wav,audio,0,3,x,nlp,x,0.7\n', '--cut', '0.5')
        self.assertEqual(rep['counts'].get('tp'), 1)
        self.assertIn('matched by stem', out)

    def test_multi_label_with_pipe(self):
        rep, _ = self.score('file,label\na.wav,nlt|mwt\n',
                            PRED_HEADER + 'a.wav,a,,,x,nlt,x,0.9\na.wav,a,,,x,mwt,x,0.9\n', '--cut', '0.5')
        self.assertEqual(rep['counts'], {'tp': 2})

    def test_alias_file_for_organiser_codes(self):
        write(self.tmp / 'aliases.csv', '# their code,our name\nSP-017,Montecincla cachinnans\n')
        rep, _ = self.score('file,label\na.wav,SP-017\n', PRED_HEADER + 'a.wav,a,,,x,nlt,x,0.9\n',
                            '--cut', '0.5', '--aliases', self.tmp / 'aliases.csv')
        self.assertEqual(rep['counts'], {'tp': 1})

    def test_no_predictions_at_all(self):
        rep, out = self.score('file,label\na.wav,nlt\nb.wav,mwt\n', PRED_HEADER)
        self.assertEqual(rep['precision'], 0.0)
        self.assertEqual(rep['counts'], {'fn': 2})
        self.assertIn('no detections at all', out)

    def test_bad_confidence_rows_skipped(self):
        rep, out = self.score('file,label\na.wav,nlt\n',
                              PRED_HEADER + 'a.wav,a,,,x,nlt,x,high\na.wav,a,,,x,nlt,x,0.9\n', '--cut', '0.5')
        self.assertEqual(rep['counts'], {'tp': 1})
        self.assertIn('skipped 1', out)

    def test_extra_predicted_files_ignored(self):
        rep, out = self.score('file,label\na.wav,nlt\n',
                              PRED_HEADER + 'a.wav,a,,,x,nlt,x,0.9\nz.wav,a,,,x,mwt,x,0.9\n', '--cut', '0.5')
        self.assertEqual(rep['precision'], 1.0)
        self.assertIn('not in the answer key', out)

    def test_species_only_ignores_blanks(self):
        rep, _ = self.score('file,label\na.jpg,empty\nb.jpg,sambar\n',
                            PRED_HEADER + 'a.jpg,i,,,x,human,x,0.9\nb.jpg,i,,,x,sambar,x,0.9\n',
                            '--cut', '0.5', '--species-only')
        self.assertEqual(rep['counts'], {'tp': 1})

    def test_same_name_in_two_folders_warns(self):
        _, out = self.score('file,label\nsite1/a.wav,nlt\nsite2/a.wav,mwt\n',
                            PRED_HEADER + 'x/a.wav,a,,,x,nlt,x,0.9\n', '--cut', '0.5')
        self.assertIn('share a name', out)

    def test_truth_from_folders(self):
        for f in ['Sambar/1.jpg', 'Sambar/2.jpg', 'empty/3.jpg', 'notes.txt']:
            write(self.tmp / 'imgs' / f, 'x')
        p = write(self.tmp / 'pred.csv', PRED_HEADER + 'Sambar/1.jpg,i,,,x,sambar,x,0.9\n'
                  'Sambar/2.jpg,i,,,x,gaur,x,0.9\nempty/3.jpg,i,,,x,blank,x,0.9\n')
        j = self.tmp / 'r.json'
        r = run('evaluate.py', '--pred', p, '--truth-folders', self.tmp / 'imgs', '--cut', '0.5', '--json', j)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(json.loads(j.read_text())['counts'], {'tp': 2, 'fp': 1, 'fn': 1})

    def test_friendly_errors_not_tracebacks(self):
        good = write(self.tmp / 'p.csv', PRED_HEADER)
        truth = write(self.tmp / 't.csv', 'file,label\na.wav,nlt\n')
        cases = [
            (['--pred', self.tmp / 'missing.csv', '--truth', truth], 'file not found'),
            (['--pred', good, '--truth', self.tmp / 'missing.csv'], 'file not found'),
            (['--pred', good, '--truth', write(self.tmp / 'empty.csv', '')], 'is empty'),
            (['--pred', good, '--truth', write(self.tmp / 'cols.csv', 'foo,bar\n1,2\n')], 'could not find'),
            (['--pred', good, '--truth', write(self.tmp / 'nolab.csv', 'file,label\n')], 'no labelled files'),
            (['--pred', good, '--truth-folders', self.tmp / 'nope'], 'folder not found'),
        ]
        for args, msg in cases:
            r = run('evaluate.py', *args)
            self.assertNotEqual(r.returncode, 0, args)
            self.assertIn(msg, r.stdout + r.stderr, args)
            self.assertNotIn('Traceback', r.stderr, args)


class PredictInputs(unittest.TestCase):
    """Input handling that does not need the models."""

    def test_missing_folder(self):
        r = run('predict.py', '--images', 'does/not/exist')
        self.assertNotEqual(r.returncode, 0)
        self.assertIn('folder not found', r.stderr)

    def test_no_flags(self):
        r = run('predict.py')
        self.assertNotEqual(r.returncode, 0)
        self.assertIn('--audio and/or --images', r.stderr)

    def test_folder_with_no_media_writes_empty_csv(self):
        tmp = Path(tempfile.mkdtemp())
        write(tmp / 'in' / 'readme.txt', 'not an image')
        out = tmp / 'deep' / 'new' / 'p.csv'
        r = run('predict.py', '--images', tmp / 'in', '--out', out)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(out.read_text().strip(), PRED_HEADER.strip())


HAS_SN = importlib.util.find_spec('speciesnet') is not None
HAS_BN = importlib.util.find_spec('birdnetlib') is not None
SAMPLES = ML / 'samples'


@unittest.skipUnless(HAS_SN and (SAMPLES / 'images').is_dir(), 'models: SpeciesNet or samples missing')
class ModelsImages(unittest.TestCase):
    def test_images_with_corrupt_and_odd_files(self):
        tmp = Path(tempfile.mkdtemp()) / 'cam folder with spaces'
        (tmp / 'nested').mkdir(parents=True)
        for f in ['african_elephants.jpg', 'blank.jpg', 'human.jpg']:
            (tmp / 'nested' / f).write_bytes((SAMPLES / 'images' / f).read_bytes())
        (tmp / 'broken.jpg').write_bytes(b'not really a jpeg')
        (tmp / 'half.jpg').write_bytes((SAMPLES / 'images' / 'ocelot.jpg').read_bytes()[:5000])
        (tmp / 'notes.txt').write_text('ignore me')
        out = tmp.parent / 'p.csv'
        r = run('predict.py', '--images', tmp, '--out', out)
        self.assertEqual(r.returncode, 0, r.stdout[-2000:] + r.stderr[-3000:])
        rows = list(csv.DictReader(open(out, encoding='utf-8')))
        by = {row['file']: row['species_key'] for row in rows}
        self.assertEqual(by.get('nested/blank.jpg'), 'blank')
        self.assertEqual(by.get('nested/human.jpg'), 'human')
        self.assertIn('nested/african_elephants.jpg', by)
        self.assertNotIn('notes.txt', by)


@unittest.skipUnless(HAS_BN and (SAMPLES / 'audio').is_dir(), 'models: BirdNET or samples missing')
class ModelsAudio(unittest.TestCase):
    def test_audio_with_corrupt_and_empty_files(self):
        tmp = Path(tempfile.mkdtemp()) / 'audio in spaces'
        tmp.mkdir(parents=True)
        (tmp / 'soundscape.wav').write_bytes((SAMPLES / 'audio' / 'soundscape.wav').read_bytes())
        (tmp / 'broken.wav').write_bytes(b'RIFF0000WAVEjunk')
        (tmp / 'empty.mp3').write_bytes(b'')
        out = tmp.parent / 'p.csv'
        # sample is a North American soundscape, so switch the Ooty location filter off for it
        r = run('predict.py', '--audio', tmp, '--out', out, '--no-location', '--min-conf', '0.5')
        self.assertEqual(r.returncode, 0, r.stdout[-2000:] + r.stderr[-3000:])
        rows = list(csv.DictReader(open(out, encoding='utf-8')))
        self.assertTrue(rows, 'expected detections in the BirdNET example soundscape')
        self.assertEqual({row['file'] for row in rows}, {'soundscape.wav'})
        for row in rows:
            self.assertTrue(0 <= float(row['confidence']) <= 1)
            self.assertLess(float(row['start_s']), float(row['end_s']))

    def test_ooty_filter_drops_foreign_birds_keeps_noise(self):
        out = Path(tempfile.mkdtemp()) / 'p.csv'
        r = run('predict.py', '--audio', SAMPLES / 'audio', '--out', out, '--min-conf', '0.5', '--date', '2026-12-19')
        self.assertEqual(r.returncode, 0, r.stderr[-3000:])
        keys = {row['species_key'] for row in csv.DictReader(open(out, encoding='utf-8'))}
        self.assertNotIn('junco hyemalis', keys)   # North American bird, not in the Nilgiris
        self.assertIn('noise', keys)                # the engine in the clip is still reported


if __name__ == '__main__':
    unittest.main()
