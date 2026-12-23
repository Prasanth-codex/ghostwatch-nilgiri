"""The locally learned parts: library, lookalike rule, sound space, calibration, quality flags."""
import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent.parent))
import local_id as L  # noqa: E402
from evidence import image_quality  # noqa: E402
from labels import NILGIRI_MAMMALS, animal_group  # noqa: E402


class LocalId(unittest.TestCase):
    def test_library_names_the_closest_species_and_reports_low_similarity_for_strangers(self):
        rng = np.random.default_rng(0)
        c = rng.normal(size=(3, 32))
        X = np.concatenate([m + .1 * rng.normal(size=(8, 32)) for m in c])
        lib = L.Library(X, np.repeat(['a a', 'b b', 'c c'], 8))
        name, p, sim = lib(c[1])
        self.assertEqual(name, 'b b')
        self.assertTrue(p > .9 and sim > .9)
        self.assertLess(lib(rng.normal(size=32))[2], .6)

    def test_lookalikes_need_a_second_opinion_only_when_a_relative_is_missing(self):
        lin = {'panthera pardus': {'panthera', 'felidae'}, 'felis chaus': {'felis', 'felidae'}, 'melursus ursinus': {'melursus', 'ursidae'}}
        self.assertEqual(L.lookalikes({'Panthera pardus', 'Melursus ursinus'}, set(lin), lin), {'panthera pardus'})
        self.assertEqual(L.lookalikes({'Panthera pardus', 'Felis chaus'}, set(lin), lin), set())

    def test_agreement_with_speciesnet(self):
        lin = {'bos gaurus': {'bos', 'bovidae', 'mammalia'}}
        for said, want in [('Bos gaurus', 1), ('bovidae', .5), ('bos taurus', .5), ('animal', 0), ('', 0), ('aves', -.5), ('sus scrofa', -1)]:
            self.assertEqual(L.taxon_match('Bos gaurus', said, lin), want, said)

    def test_space_removes_what_all_files_share(self):
        rng = np.random.default_rng(1)
        X = rng.normal(size=(40, 16)) + 5
        self.assertGreater(float(L.unit(X[0]) @ L.unit(X[1])), .9)
        s = L.Space(X)
        self.assertLess(abs(float(s(X[0]) @ s(X[1]))), .8)
        self.assertAlmostEqual(float(np.linalg.norm(s(X[0]))), 1, places=5)

    def test_animal_groups_and_local_list(self):
        self.assertEqual(animal_group('Pavo cristatus', 'Indian Peafowl'), 'aves')
        for name in NILGIRI_MAMMALS:      # includes the tahr, which SpeciesNet's taxonomy lacks
            self.assertEqual(animal_group(name), 'mammalia', name)
        self.assertIn('nilgiritragus hylocrius', NILGIRI_MAMMALS)
        self.assertNotIn('pseudois nayaur', NILGIRI_MAMMALS)      # blue sheep: Himalaya only

    def test_blurred_dark_and_cut_off_photos_are_flagged(self):
        from PIL import Image, ImageFilter
        im = Image.fromarray(np.random.default_rng(2).integers(0, 255, (300, 300, 3), dtype=np.uint8))
        inside = [.2, .2, .5, .5]
        self.assertEqual(image_quality(im, (300, 300), inside), [])
        shapes = im.resize((6, 6), Image.NEAREST).resize((300, 300), Image.NEAREST)
        self.assertNotIn('blurred', image_quality(shapes, (300, 300), inside))
        self.assertIn('blurred', image_quality(shapes.filter(ImageFilter.GaussianBlur(4)), (300, 300), inside))
        self.assertIn('very dark', image_quality(im.point(lambda v: v // 12), (300, 300), inside))
        self.assertTrue(any('edge' in f for f in image_quality(im, (300, 300), [0, .2, .5, .5])))


if __name__ == '__main__':
    unittest.main()
