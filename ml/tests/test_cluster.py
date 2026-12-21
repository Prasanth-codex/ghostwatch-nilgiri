"""Tests for the evidence and clustering behind the dashboard's upload view.

    ml\\.venv\\Scripts\\python -m unittest discover -s ml/tests -v
"""
import importlib.util
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np

ML = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ML))
import evidence as ev  # noqa: E402
from cluster import cluster  # noqa: E402

HAS_MODELS = all(importlib.util.find_spec(m) for m in ('speciesnet', 'birdnetlib'))
SAMPLES = ML / 'samples'


def item(i, v, unfamiliar=True, kind='audio', label=''):
    return {'id': i, 'kind': kind, 'embedding': ev.pack(v), 'unfamiliar': unfamiliar, 'label': label}


class Cluster(unittest.TestCase):
    def setUp(self):
        self.rng = np.random.default_rng(4)
        self.a, self.b, self.c = self.rng.normal(size=(3, 256))

    def near(self, v):
        return v + self.rng.normal(scale=.3, size=v.shape)

    def test_groups_similar_leaves_loner_alone(self):
        items = [item(f'a{i}', self.near(self.a)) for i in range(3)] + \
                [item(f'b{i}', self.near(self.b)) for i in range(2)] + [item('lone', self.c)]
        out = cluster(items)
        self.assertEqual(sorted(sorted(c['members']) for c in out['clusters']), [['a0', 'a1', 'a2'], ['b0', 'b1']])
        self.assertIsNone(next(p for p in out['points'] if p['id'] == 'lone')['cluster'])
        self.assertTrue(all(0 <= p['x'] <= 100 and 0 <= p['y'] <= 100 for p in out['points']))

    def test_known_species_are_reference_only(self):
        out = cluster([item('a0', self.near(self.a)), item('a1', self.near(self.a)),
                       item('k', self.near(self.b), False, label='Grey junglefowl')])
        self.assertEqual(out['clusters'][0]['members'], ['a0', 'a1'])
        self.assertEqual(out['clusters'][0]['nearest']['label'], 'Grey junglefowl')
        self.assertLess(out['clusters'][0]['nearest']['similarity'], .5)

    def test_sound_and_photo_never_mix(self):
        out = cluster([item('s', self.a), item('p', self.a, kind='image')])
        self.assertEqual(out['clusters'], [])
        xs = {p['id']: p['x'] for p in out['points']}
        self.assertLess(xs['s'], 50)
        self.assertGreater(xs['p'], 50)

    def test_small_and_empty_inputs(self):
        self.assertEqual(cluster([])['points'], [])
        self.assertEqual(len(cluster([item('x', self.a)])['points']), 1)
        same = cluster([item('x', self.a), item('y', self.a)])
        self.assertEqual(len(same['clusters']), 1)
        self.assertTrue(all(np.isfinite([p['x'], p['y']]).all() for p in same['points']))

    def test_pack_keeps_direction(self):
        v = self.a / np.linalg.norm(self.a)
        self.assertGreater(float(v @ ev.unpack(ev.pack(self.a))), .999)


class Sound(unittest.TestCase):
    R = ev.RATE

    def noise(self, s=30):
        return np.random.default_rng(0).normal(scale=.02, size=s * self.R).astype(np.float32)

    def test_call_found_and_measured(self):
        y = self.noise()
        t = np.arange(int(.8 * self.R)) / self.R
        y[12 * self.R:12 * self.R + len(t)] += .3 * np.sin(2 * np.pi * (3000 + 800 * t) * t)
        bg = ev.background(y)
        at = ev.loudest_window(y, bg)
        self.assertEqual(at, 12)
        w = y[12 * self.R:15 * self.R]
        self.assertGreater(ev.contrast_db(w, bg), ev.CALL_DB)
        lo, hi = ev.call_band(w, bg)
        self.assertTrue(2.5 < lo < 3.2 and 3.8 < hi < 4.6, (lo, hi))

    def test_plain_noise_is_not_a_call(self):
        y = self.noise()
        bg = ev.background(y)
        self.assertLess(max(ev.contrast_db(y[s:s + 3 * self.R], bg) for s in range(0, len(y), 3 * self.R)), ev.CALL_DB)
        self.assertFalse(ev.is_tonal(bg))

    def test_steady_chorus_is_not_dismissed(self):
        y = self.noise() + .1 * np.sin(2 * np.pi * 4000 * np.arange(30 * self.R) / self.R).astype(np.float32)
        self.assertTrue(ev.is_tonal(ev.background(y)))

    def test_recording_time(self):
        self.assertEqual(ev.taken_at('AM03_20261219_061420.WAV'), '2026-12-19T06:14:20')
        self.assertIsNone(ev.taken_at('clip-20269999_999999.wav'))
        self.assertIsNone(ev.taken_at('song.mp3'))


@unittest.skipUnless(HAS_MODELS and (SAMPLES / 'images').is_dir(), 'models: libraries or samples missing')
class EvidenceWithModels(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from engine import Engine
        cls.e = Engine(external=False)
        cls.audio = cls.e.analyze(SAMPLES / 'audio' / 'soundscape.wav', 11.29, 76.59, evidence=True)

    def test_out_of_area_bird_is_never_known(self):
        r = self.audio     # a confident North American bird, "heard" at Ooty
        self.assertGreater(r['top']['confidence'], .7)
        self.assertEqual((r['status'], r['out_of_area'], r['unfamiliar'], r['habitat']['expected']), ('ambiguous', True, True, False))

    def test_audio_evidence_is_complete(self):
        x = self.audio['evidence']
        self.assertTrue(x['spectrogram'].startswith('data:image/jpeg'))
        self.assertLessEqual(x['segment_s'], 30)
        self.assertTrue(x['events'] and all(0 <= e['t0'] < e['t1'] <= x['segment_s'] and e['f0'] < e['f1'] for e in x['events']))
        self.assertEqual(len(ev.unpack(x['embedding'])), 1024)

    def test_plain_noise_clip_is_noise_and_unknown_sound_is_unknown(self):
        import soundfile
        tmp = Path(tempfile.mkdtemp())
        y = np.random.default_rng(0).normal(scale=.02, size=15 * ev.RATE)
        soundfile.write(tmp / 'n.wav', y, ev.RATE)
        r = self.e.analyze(tmp / 'n.wav', 11.29, 76.59, evidence=True)
        self.assertEqual((r['status'], r['unfamiliar']), ('noise', False), r['top'])
        # the same static with a loud sweep that is no known species must not be thrown away as noise
        t = np.arange(int(1.2 * ev.RATE)) / ev.RATE
        for s in (4, 7, 10):
            y[s * ev.RATE:s * ev.RATE + len(t)] += .3 * np.sin(2 * np.pi * (3000 + 900 * t) * t) * (np.sin(2 * np.pi * 9 * t) > 0)
        soundfile.write(tmp / 'c.wav', y, ev.RATE)
        r = self.e.analyze(tmp / 'c.wav', 11.29, 76.59, evidence=True)
        self.assertTrue(r['evidence']['clear_call'])
        self.assertNotIn(r['status'], ('noise', 'known'), r['top'])

    def test_similar_photos_group_and_others_do_not(self):
        from PIL import Image
        tmp = Path(tempfile.mkdtemp())
        with Image.open(SAMPLES / 'images' / 'ocelot.jpg') as im:
            im.transpose(Image.FLIP_LEFT_RIGHT).save(tmp / 'flip.jpg')
        rs = [self.e.analyze(p, 11.29, 76.59, evidence=True) for p in
              (SAMPLES / 'images' / 'ocelot.jpg', tmp / 'flip.jpg', SAMPLES / 'images' / 'african_elephants.jpg')]
        out = cluster([{'id': str(i), 'kind': 'image', 'embedding': r['evidence']['embedding'],
                        'unfamiliar': r['unfamiliar'], 'label': ''} for i, r in enumerate(rs)])
        self.assertEqual([c['members'] for c in out['clusters']], [['0', '1']])


if __name__ == '__main__':
    unittest.main()
