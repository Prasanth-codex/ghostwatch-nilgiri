"""Run with:  ml\\.venv\\Scripts\\python -m unittest discover -s ghost/tests"""
import itertools
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from analyse import BUDGET, choose_sites, trend_verdict, verdict, visit_value  # noqa: E402
from clean import DATA, WAVES, load  # noqa: E402
from model import Grid, Occupancy, folds  # noqa: E402

if not (DATA / 'surveys.csv').exists():
    raise unittest.SkipTest("the organisers' files are not in ghost/data")
D = load()
G = Grid(D)


class Cleaning(unittest.TestCase):
    def test_every_key_appears_once(self):
        self.assertEqual(len(D['habitat']), 120 * 4)
        self.assertEqual(len(D['surveys']), 120 * 4 * 12)
        self.assertEqual(len(D['detections']), 120 * 4 * 12 * 10)
        self.assertFalse(D['detections'].duplicated(['survey_id', 'species_id']).any())

    def test_values_are_possible(self):
        s, d = D['surveys'], D['detections']
        self.assertEqual(set(s.modality), {'audio', 'camera'})
        self.assertEqual(set(s.firmware), {'F1', 'F2'})
        self.assertTrue((s.active_minutes.dropna() <= s.scheduled_minutes[s.active_minutes.notna()]).all())
        for v in (s.noise_index, s.rain_index, s.obstruction_index, d.model_score):
            self.assertTrue(v.dropna().between(0, 1).all())
        self.assertEqual(set(d.reported_detection.dropna()), {0, 1})

    def test_messy_values(self):
        with tempfile.TemporaryDirectory() as tmp:
            for f in DATA.glob('*.csv'):
                Path(tmp, f.name).write_bytes(f.read_bytes())
            p = Path(tmp, 'detector_outputs.csv')
            t = pd.read_csv(p, dtype=str, keep_default_na=False).head(2)
            t.loc[0] = [' site-001-w0-v01 ', 'sp01', 'TRUE', '61.5%', '-1']
            t.loc[1] = ['SITE-001-W0-V01', 'SP01', '', '', '3']
            t.to_csv(p, index=False)
            d = load(tmp)['detections']
            self.assertEqual(len(d), 1)
            self.assertEqual(d.reported_detection[0], 1)
            self.assertAlmostEqual(d.model_score[0], .615)
            self.assertEqual(d.event_count[0], 3)       # the gap in one copy is filled from the other


    def edited(self, name, change):
        with tempfile.TemporaryDirectory() as tmp:
            for f in DATA.glob('*.csv'):
                Path(tmp, f.name).write_bytes(f.read_bytes())
            p = Path(tmp, name)
            change(pd.read_csv(p, dtype=str, keep_default_na=False)).to_csv(p, index=False)
            return load(tmp)

    def test_unusable_files_stop_with_a_plain_message(self):
        with self.assertRaisesRegex(SystemExit, 'audit_cost is missing'):
            self.edited('sites.csv', lambda t: t.assign(audit_cost=[''] + list(t.audit_cost[1:])))
        with self.assertRaisesRegex(SystemExit, 'has no column audit_cost'):
            self.edited('sites.csv', lambda t: t.drop(columns='audit_cost'))
        with self.assertRaisesRegex(SystemExit, 'no rows'):
            self.edited('sites.csv', lambda t: t.head(0))

    def test_rows_outside_the_study_are_dropped_and_counted(self):
        out = self.edited('surveys.csv', lambda t: t.assign(wave=['W9'] + list(t.wave[1:])))
        self.assertEqual(len(out['surveys']), 120 * 4 * 12 - 1)
        self.assertIn('wave: not in the study', set(out['log'].iloc[:, 1]))


class Separation(unittest.TestCase):
    def test_blind_sites_never_train(self):
        self.assertEqual(len(G.blind), 60)
        self.assertFalse(set(G.cal) & set(G.blind))
        self.assertTrue(np.isnan(G.truth[G.blind]).all())

    def test_folds_hold_out_whole_sites_once(self):
        f = folds(G, 10)
        self.assertEqual(sorted(np.concatenate(f)), sorted(G.cal))

    def test_devices_that_recorded_nothing_are_ignored(self):
        self.assertFalse((G.obs.active_minutes == 0).any())


class Model(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.m = Occupancy().fit(G, G.cal)
        cls.r = cls.m.predict(G, draws=400, rng=np.random.default_rng(1))

    def test_matches_brute_force(self):
        """The forward-backward result must equal adding up all 16 possible histories."""
        p0, A = self.m.dynamics(G)
        L = self.r['evidence']
        for s, k in [(0, 0), (33, 4), (100, 9)]:
            w = {}
            for z in itertools.product((0, 1), repeat=4):
                v = (p0[s, k] if z[0] else 1 - p0[s, k]) * np.exp(L[s, k, 0] * z[0])
                for t in range(1, 4):
                    v *= A[s, k, t, z[t - 1], z[t]] * np.exp(L[s, k, t] * z[t])
                w[z] = v
            tot = sum(w.values())
            for t in range(4):
                self.assertAlmostEqual(self.r['p'][s, k, t], sum(v for z, v in w.items() if z[t]) / tot, places=8)
            for a, b in itertools.product((0, 1), repeat=2):
                self.assertAlmostEqual(self.r['joint'][s, k, a, b], sum(v for z, v in w.items() if (z[0], z[3]) == (a, b)) / tot, places=8)

    def test_sampled_histories_agree(self):
        self.assertLess(abs(self.r['z'].mean(0) - self.r['p']).max(), .13)

    def test_a_better_recording_makes_silence_count_for_more(self):
        """Same silent audio survey: full recording in a quiet place against a short one in noise."""
        m = G.obs[(G.obs.modality == 'audio') & (G.obs.reported_detection == 0)].copy()
        good, bad = m.copy(), m.copy()
        good['active_minutes'], good['noise_index'] = 60, .1
        bad['active_minutes'], bad['noise_index'] = 10, .9
        z = [self.m.obs.z(Grid._evidence_features(x)).mean() for x in (good, bad)]
        self.assertLess(z[0], z[1])


class Decisions(unittest.TestCase):
    def test_plan_is_the_best_possible(self):
        rng = np.random.default_rng(3)
        for _ in range(8):
            n = 12
            cost, value, region = rng.integers(1, 6, n), rng.random(n), np.array(['A', 'B', 'C'] * 4)
            best = max(value[list(c)].sum() for r in range(6, n + 1) for c in itertools.combinations(range(n), r)
                       if cost[list(c)].sum() <= 20 and all((region[list(c)] == x).sum() >= 2 for x in 'ABC'))
            pick = choose_sites(cost, region, value, budget=20)
            self.assertAlmostEqual(value[pick].sum(), best)

    def test_impossible_budget_is_refused(self):
        with self.assertRaises(ValueError):
            choose_sites([5] * 6, ['A', 'A', 'B', 'B', 'C', 'C'], np.ones(6), budget=20)

    def test_verdicts(self):
        J = lambda never, gained, lost, stayed: np.array([[never, gained], [lost, stayed]])
        self.assertEqual(verdict(True, False, J(.05, .0, .9, .05)), 'genuine_loss')
        self.assertEqual(verdict(True, False, J(.1, .0, .2, .7)), 'ghost_loss')
        self.assertEqual(verdict(True, False, J(.8, .0, .1, .1)), 'false_start')
        self.assertEqual(verdict(False, True, J(.8, .1, .1, .0)), 'phantom_gain')
        self.assertEqual(trend_verdict(.05, -.2, -.3, -.1), 'hidden_decline')
        self.assertEqual(trend_verdict(-.25, -.05, -.2, .1), 'misleading_decline')

    def test_a_visit_is_worth_most_where_the_loss_is_in_doubt(self):
        sure, doubt = np.array([[.0, .0], [1., .0]]), np.array([[.0, .0], [.5, .5]])
        self.assertAlmostEqual(float(visit_value(sure)), 0, places=6)
        self.assertAlmostEqual(float(visit_value(doubt)), 1, places=6)


class Outputs(unittest.TestCase):
    out = Path(__file__).resolve().parents[1] / 'out'

    def test_presence_table_is_complete(self):
        t = pd.read_csv(self.out / 'presence_probability.csv')
        self.assertEqual(len(t), 120 * 10 * len(WAVES))
        self.assertTrue(t.p_present.between(0, 1).all())
        self.assertTrue(((t.low_90 <= t.p_present) & (t.p_present <= t.high_90)).all())

    def test_field_plan_obeys_the_rules(self):
        t = pd.read_csv(self.out / 'field_plan.csv').merge(D['sites'], on='site_id')
        self.assertLessEqual(t.audit_cost.sum(), BUDGET)
        self.assertTrue((t.groupby('region_x').size().reindex(['NORTH', 'CENTRAL', 'SOUTH']) >= 2).all())
        self.assertFalse(t.site_id.isin(D['reference'].site_id).any())


if __name__ == '__main__':
    unittest.main()
