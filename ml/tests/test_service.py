"""Tests for the upload service, the internet fallback and the trained-classifier pieces.

    ml\\.venv\\Scripts\\python -m unittest discover -s ml/tests -v

Fast tests stub the models out. Tests marked "models" load BirdNET / SpeciesNet.
"""
import importlib.util
import io
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import numpy as np

ML = Path(__file__).resolve().parent.parent
ROOT = ML.parent
sys.path.insert(0, str(ML))
sys.path.insert(0, str(ROOT))

HAS_MODELS = all(importlib.util.find_spec(m) for m in ('speciesnet', 'birdnetlib'))
SAMPLES = ML / 'samples'


class HeadOpenSet(unittest.TestCase):
    """The trained classifier must say "not mine" for things unlike its training data."""

    def make(self):
        from sklearn.linear_model import LogisticRegression
        from sklearn.pipeline import make_pipeline
        from sklearn.preprocessing import StandardScaler

        from embed import Head
        rng = np.random.default_rng(1)
        X = np.vstack([rng.normal(0, 1, (20, 16)), rng.normal(6, 1, (20, 16))]).astype(np.float32)
        y = np.array(['nlt'] * 20 + ['mwt'] * 20)
        model = make_pipeline(StandardScaler(), LogisticRegression(max_iter=1000)).fit(X, y)
        return Head(model, model.classes_, 'audio', X=X, y=y), rng

    def test_inside_and_outside(self):
        head, rng = self.make()
        k, p, inside = head.predict_one(rng.normal(0, 1, 16))
        self.assertEqual((k, inside), ('nlt', True))
        k, p, inside = head.predict_one(np.full(16, 40.0))   # far from everything it learnt
        self.assertFalse(inside)
        self.assertGreater(p, 0.9)  # ...even though the raw classifier is "sure": exactly the danger

    def test_survives_save_and_load(self):
        import joblib
        head, rng = self.make()
        buf = io.BytesIO()
        joblib.dump(head, buf)
        buf.seek(0)
        again = joblib.load(buf)
        self.assertEqual(again.predict_one(np.full(16, 40.0))[2], False)


class External(unittest.TestCase):
    def test_offline_never_raises(self):
        import requests

        import external
        external.gbif.cache_clear()
        external.wikipedia.cache_clear()
        with mock.patch.object(external.requests, 'get', side_effect=requests.ConnectionError('offline')):
            out = external.lookup('Myophonus horsfieldii', 11.29, 76.59)
        self.assertIsNone(out['gbif'])
        self.assertEqual(len(out['errors']), 2)

    def test_range_messages(self):
        import external
        external.gbif.cache_clear()
        external.wikipedia.cache_clear()

        def fake(name, lat, lon, n_india, n_near):
            return {'matched': True, 'rank': 'species', 'name': name, 'records_in_india': n_india,
                    'records_near_site': n_near}
        cases = [((0, 0), 'no record of this species in India'), ((2, 0), 'only 2 records'),
                 ((500, 0), 'within about 50 km'), ((500, 40), None)]
        for (india, near), expect in cases:
            with mock.patch.object(external, 'gbif', lambda n, la, lo: fake(n, la, lo, india, near)), \
                 mock.patch.object(external, 'wikipedia', lambda n: None):
                msg = external.lookup('Some species', 11.3, 76.6)['out_of_range']
            if expect is None:
                self.assertIsNone(msg)
            else:
                self.assertIn(expect, msg)


class SoundDoubt(unittest.TestCase):
    def test_reasons_to_ask_a_person(self):
        from local_id import sound_doubt
        self.assertEqual(sound_doubt(0.1, 0.5, 0.2), [])
        self.assertEqual(sound_doubt(0.6, 0.5, 0.2), ['several'])
        self.assertEqual(sound_doubt(0.6, 0.1, 0.2), ['several', 'novel'])

    def test_a_sound_unlike_all_confirmed_ones_is_new(self):
        from local_id import Heard, sound_doubt
        rng = np.random.default_rng(1)
        kinds = np.repeat(rng.normal(size=(4, 32)), 6, axis=0)
        h = Heard(kinds + rng.normal(scale=.2, size=kinds.shape), np.arange(24) % 6, np.ones(24, bool))
        self.assertEqual(sound_doubt(0, h.nearest(kinds[0]), h.cut), [])
        self.assertEqual(sound_doubt(0, h.nearest(rng.normal(size=32)), h.cut), ['novel'])


class PlainChecks(unittest.TestCase):
    def test_a_steady_hum_is_a_machine_and_a_broken_call_is_not(self):
        from evidence import RATE, is_machine
        t = np.arange(RATE * 5) / RATE
        tone = .3 * np.sin(2 * np.pi * 440 * t)
        self.assertTrue(is_machine(tone))
        self.assertFalse(is_machine(tone * (np.sin(2 * np.pi * 3 * t) > 0)))
        self.assertFalse(is_machine(np.zeros(RATE * 5)))

    def test_a_clock_set_to_the_future_is_ignored(self):
        from evidence import taken_at
        self.assertEqual(taken_at('20251219_061420.WAV'), '2025-12-19T06:14:20')
        self.assertIsNone(taken_at('20991219_061420.WAV'))

    def test_two_names_for_one_dove(self):
        from labels import best_key
        self.assertEqual(best_key('Spilopelia chinensis', ''), best_key('Streptopelia chinensis', ''))


class Service(unittest.TestCase):
    """The HTTP layer, with the models stubbed so these run in a second."""

    @classmethod
    def setUpClass(cls):
        with mock.patch.dict('os.environ', {'CANOPY_AUDIO': '0', 'CANOPY_IMAGES': '0'}):
            import importlib
            import server.app as app_module
            cls.app_module = importlib.reload(app_module)
        from fastapi.testclient import TestClient
        cls.app_module.state.update(ready=True, error=None)
        cls.client = TestClient(cls.app_module.app)

    def setUp(self):
        self.app_module.recent.clear()

    def post(self, name, data=b'x' * 100, **form):
        return self.client.post('/analyze', files={'file': (name, data)}, data=form)

    def test_health_and_index(self):
        self.assertTrue(self.client.get('/health').json()['ok'])
        self.assertIn('POST /analyze', self.client.get('/').json()['endpoints'])

    def test_rejects_bad_input_with_clear_messages(self):
        cases = [(self.post('notes.txt'), 400, 'unsupported file type'),
                 (self.post('a.jpg', b''), 400, 'is empty'),
                 (self.post('a.jpg', lat='200'), 400, 'out of range'),
                 (self.post('a.jpg', date='19/12/2026'), 400, '2026-12-19'),
                 (self.client.get('/lookup', params={'name': ' '}), 400, 'scientific name')]
        for r, code, text in cases:
            self.assertEqual(r.status_code, code, r.text)
            self.assertIn(text, r.json()['detail'])

    def test_size_limit(self):
        with mock.patch.dict(self.app_module.MAX_MB, {'image': 1}):
            r = self.post('big.jpg', b'x' * (1024 * 1024 + 10))
        self.assertEqual(r.status_code, 413)

    def test_too_many_files_and_a_full_queue_are_refused(self):
        app = self.app_module
        with mock.patch.object(app, 'PER_MINUTE', 2):
            codes = [self.post('notes.txt').status_code for _ in range(3)]
        self.assertEqual(codes, [400, 400, 429])
        app.recent.clear()
        with mock.patch.object(app, 'MAX_WAITING', 0):
            self.assertEqual(self.post('a.jpg').status_code, 503)
        self.assertEqual(app.waiting[0], 0)

    def test_future_date_is_refused(self):
        r = self.post('a.jpg', date='2099-01-01')
        self.assertEqual((r.status_code, 'future' in r.json()['detail']), (400, True))

    def test_cluster_refuses_nan_politely(self):
        r = self.client.post('/cluster', content='{"items": [{"id": "a", "kind": "audio", "embedding": NaN}]}',
                             headers={'Content-Type': 'application/json'})
        self.assertEqual(r.status_code, 422, r.text)

    def test_engine_errors_become_422_or_500(self):
        eng = self.app_module.engine
        with mock.patch.object(eng, 'analyze', side_effect=ValueError('the image is damaged')):
            r = self.post('a.jpg')
        self.assertEqual((r.status_code, 'damaged' in r.json()['detail']), (422, True))
        with mock.patch.object(eng, 'analyze', side_effect=RuntimeError('boom')):
            r = self.post('a.jpg')
        self.assertEqual(r.status_code, 500)
        self.assertNotIn('boom', r.json()['detail'])  # internals are not leaked to the browser

    def test_success_passes_site_and_date(self):
        eng = self.app_module.engine
        with mock.patch.object(eng, 'analyze', return_value={'status': 'known', 'top': None}) as m:
            r = self.post('clip.wav', lat='11.29', lon='76.59', date='2026-12-19', external='false')
        self.assertEqual(r.status_code, 200)
        args, kwargs = m.call_args
        self.assertEqual((args[1], args[2], args[3].day, kwargs['external']), (11.29, 76.59, 19, False))
        self.assertEqual(r.json()['file'], 'clip.wav')

    def test_cluster_over_http(self):
        from evidence import pack
        rng = np.random.default_rng(2)
        v = rng.normal(size=64)
        items = [{'id': f'u{i}', 'kind': 'audio', 'embedding': pack(v + rng.normal(scale=.2, size=64)), 'unfamiliar': True}
                 for i in range(3)]
        r = self.client.post('/cluster', json={'items': items})
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(r.json()['clusters'][0]['members'], ['u0', 'u1', 'u2'])
        self.assertEqual(self.client.post('/cluster', json={'items': []}).json()['points'], [])
        for bad in ('not base64!', pack(np.ones(9))):    # unreadable, or a different length from the others
            r = self.client.post('/cluster', json={'items': [*items, {**items[0], 'id': 'x', 'embedding': bad}]})
            self.assertEqual(r.status_code, 422, r.text)

    def test_cors_only_for_canopy(self):
        ok = self.client.options('/analyze', headers={'Origin': 'https://ghostwatch-nilgiri.vercel.app',
                                                      'Access-Control-Request-Method': 'POST'})
        bad = self.client.options('/analyze', headers={'Origin': 'https://evil.example',
                                                       'Access-Control-Request-Method': 'POST'})
        self.assertEqual(ok.headers.get('access-control-allow-origin'), 'https://ghostwatch-nilgiri.vercel.app')
        self.assertIsNone(bad.headers.get('access-control-allow-origin'))


class TrainMatching(unittest.TestCase):
    def test_labelled_pairs_by_path_or_name(self):
        from train import labelled
        tmp = Path(tempfile.mkdtemp())
        for f in ['a/x1.wav', 'b/x2.wav', 'x3.wav', 'x4.wav', 'x5.wav']:
            (tmp / f).parent.mkdir(parents=True, exist_ok=True)
            (tmp / f).write_bytes(b'x')
        truth = {'a/x1.wav': {'nlt'}, 'C:\\other\\X2.WAV': {'mwt'}, 'x3.wav': {'nlt', 'mwt'}, 'x4.wav': set()}
        pairs, multi, missing = labelled(tmp, {'.wav'}, truth)
        self.assertEqual(sorted((p.name, l) for p, l in pairs), [('x1.wav', 'nlt'), ('x2.wav', 'mwt')])
        self.assertEqual((multi, missing), (2, 1))

    def test_refuses_single_class(self):
        from train import train
        X = np.random.default_rng(0).normal(size=(6, 4))
        with self.assertRaises(SystemExit):
            train('audio', X, np.array(['nlt'] * 6), 3, 5)


@unittest.skipUnless(HAS_MODELS and (SAMPLES / 'images').is_dir(), 'models: libraries or samples missing')
class EngineWithModels(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from engine import Engine
        cls.e = Engine(external=False)

    def test_photo_and_family_level(self):
        r = self.e.analyze(SAMPLES / 'images' / 'domestic_cattle.jpg', 11.29, 76.59)
        self.assertEqual((r['status'], r['top']['key']), ('known', 'bos taurus'))
        r = self.e.analyze(SAMPLES / 'images' / 'ocelot.jpg', 11.29, 76.59)  # not in India: rolled up to family
        self.assertEqual(r['status'], 'ambiguous')
        self.assertTrue(any('ocelot' in n for n in r['notes']))

    def test_confidence_says_whether_it_was_measured(self):
        r = self.e.analyze(SAMPLES / 'images' / 'ocelot.jpg', 11.29, 76.59)   # not local, however much it looks like a leopard
        self.assertEqual((r['status'], r['unfamiliar'], r['top']['measured']), ('ambiguous', True, False))
        if self.e.local:
            self.assertLessEqual(r['top']['confidence'], .5)
            r = self.e.analyze(SAMPLES / 'images' / 'african_elephants.jpg', 11.29, 76.59)
            self.assertEqual((r['status'], r['unfamiliar'], r['top']['measured']), ('ambiguous', True, False))   # an African elephant is not a known Asian one
            self.assertLessEqual(r['top']['confidence'], .5)

    @unittest.skipUnless((SAMPLES / 'demo' / '2_nilgiri_tahr.jpg').is_file(), 'demo photo missing')
    def test_photo_stored_sideways_gets_the_same_answer(self):
        from PIL import Image, ImageOps
        with Image.open(SAMPLES / 'demo' / '2_nilgiri_tahr.jpg') as im:
            im = ImageOps.exif_transpose(im).convert('RGB')
        tmp, exif = Path(tempfile.mkdtemp()) / 'phone.jpg', Image.Exif()
        exif[274] = 6
        im.transpose(Image.ROTATE_90).save(tmp, exif=exif, quality=95)
        a, b = self.e.analyze(SAMPLES / 'demo' / '2_nilgiri_tahr.jpg'), self.e.analyze(tmp)
        self.assertEqual((b['status'], b['top']['key']), (a['status'], a['top']['key']))

    def test_blank_person_vehicle(self):
        for f, status in [('blank.jpg', 'blank'), ('human.jpg', 'human'), ('vehicle.jpg', 'vehicle')]:
            self.assertEqual(self.e.analyze(SAMPLES / 'images' / f)['status'], status, f)

    def test_damaged_photo_rejected_not_called_blank(self):
        tmp = Path(tempfile.mkdtemp()) / 'half.jpg'
        tmp.write_bytes((SAMPLES / 'images' / 'ocelot.jpg').read_bytes()[:5000])
        with self.assertRaises(ValueError):
            self.e.analyze(tmp)

    def test_audio_wider_search_and_animals_before_noise(self):
        r = self.e.analyze(SAMPLES / 'audio' / 'soundscape.wav', 11.29, 76.59)
        self.assertEqual(r['source'], 'wider-search')       # North American birds are not on the Ooty list
        self.assertNotIn(r['top']['key'], ('noise',))        # birds win over the engine noise

    def test_gpu_not_hidden_by_birdnet(self):
        import torch
        if not torch.cuda.is_available():
            self.skipTest('no GPU on this machine')
        self.e.birdnet()
        self.assertNotEqual(__import__('os').environ.get('CUDA_VISIBLE_DEVICES'), '')


if __name__ == '__main__':
    unittest.main()
