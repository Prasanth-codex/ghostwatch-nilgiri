"""What the platform learned from local wildlife files, on top of the big pretrained models.

Space    removes what all recordings share, learned from *unlabelled* files, so "similar" means similar calls
         and not "recorded outdoors, like everything else".
Library  names Nilgiri species from DINOv2 (self-supervised) fingerprints and about a dozen example photos each.
         SpeciesNet has no class for the Nilgiri tahr and rarely settles on giant squirrel, sloth bear or grey junglefowl.
Calibrated  turns model scores into "how often is an answer like this right?", measured on labelled files.

Fitted by calibrate.py and saved to ml/models/nilgiri.joblib; engine.py uses the same code, so what was measured is what runs.
"""
from pathlib import Path

import numpy as np

FILE = Path(__file__).parent / 'models' / 'nilgiri.joblib'

NO_CLASS = {'nilgiritragus hylocrius', 'semnopithecus johnii', 'urva smithii'}      # species SpeciesNet cannot name
KNOWN_AT = 0.7      # calibrated chance of being right a photo needs for "known"

# Nearly all test recordings hold a familiar bird, so a weak score looks more trustworthy there than it is in the field.
# Below SOUND_FROM a BirdNET score is therefore left as it is, and known / ambiguous still go by the score itself.
SOUND_FROM = 0.4


def unit(X):
    X = np.asarray(X, dtype=np.float64)
    return X / np.maximum(np.linalg.norm(X, axis=-1, keepdims=True), 1e-9)


def logit(p):
    p = np.clip(np.asarray(p, dtype=float), .001, .999)
    return np.log(p / (1 - p))


class Space:
    """Subtracts what all files have in common (outdoor sound, microphones), learned from *unlabelled* files.
    Stronger adjustments (whitening, contrastive training, BirdAVES) were tried and did worse on unseen species."""

    def __init__(self, X):
        self.mean = unit(X).mean(axis=0).astype(np.float32)

    def __call__(self, x):
        return unit(unit(x) - self.mean).astype(np.float32)


class Library:
    """Species from a few examples each. `names` are scientific names."""

    def __init__(self, X, names):
        from sklearn.linear_model import LogisticRegression
        self.X, self.names = unit(X).astype(np.float32), np.asarray(names)
        self.lr = LogisticRegression(C=10, max_iter=3000, class_weight='balanced').fit(self.X, self.names)

    def __call__(self, x):
        """-> (species, probability among the library's species, similarity to its closest examples)"""
        x = unit(x).reshape(-1)
        p = self.lr.predict_proba(x[None])[0]
        name = self.lr.classes_[int(np.argmax(p))]
        s = np.sort(self.X[self.names == name] @ x)[::-1][:3]
        return str(name), float(p.max()), float(s.mean())


def taxon_match(scientific, top, lineage):
    """Does SpeciesNet's answer support this species? 1 same species, 0.5 same family or genus, 0 says little, -1 disagrees.
    lineage: scientific name -> {species, genus, family, order, class}"""
    mine = lineage.get(scientific.lower(), set())
    said = (top or '').lower()
    if not said or said in ('animal', 'blank', 'mammalia', 'aves'):
        return -.5 if said in ('mammalia', 'aves') and said not in mine else 0
    if said == scientific.lower():
        return 1
    if said in mine:
        return .5
    first = said.split()[0]
    return .5 if first in mine else -1


def lookalikes(library, local, lineage):
    """Library species that SpeciesNet must also name before they count as known: SpeciesNet has a class for them, and
    their family has other local species the library has no examples of (a leopard cat must not become a "leopard")."""
    names = {n.lower() for n in library}
    family = {s: {t for t in lineage.get(s, ()) if t.endswith('idae')} for s in {*names, *local}}
    return {s for s in names if s in lineage and s not in NO_CLASS
            and any(family[o] & family[s] for o in local if o not in names)}


def photo_features(p, sim, match):
    return [float(logit(p)), sim, match]


def sound_features(conf, area, windows):
    """BirdNET's score, how likely the species is at this place and season, and in how many moments it was heard."""
    return [float(logit(conf)), float(np.log(max(area if area is not None else .1, .01))), float(np.log1p(min(windows, 10)))]


def sound_doubt(rival, nearest, cut):
    """Reasons a confident BirdNET name still needs a person. -> list of 'several', 'novel'
    rival: best score of any other species in the clip. nearest: similarity to the closest confirmed local recording."""
    return (['several'] if rival >= SOUND_FROM else []) + (['novel'] if nearest is not None and nearest < cut else [])


class Heard:
    """Confirmed local recordings. A sound unlike all of them is new to us, whatever name BirdNET gives it.
    `cut`: 95% of correctly named recordings are at least this close to one made by somebody else."""

    def __init__(self, X, who, trusted):
        self.space = Space(X)
        self.X = self.space(X)
        S = self.X @ self.X.T
        S[who[:, None] == who[None]] = -1
        self.cut = float(np.quantile(S.max(axis=1)[trusted], .05))

    def nearest(self, x):
        return float((self.X @ self.space(x).reshape(-1)).max())


class Calibrated:
    def __init__(self, F, right):
        from sklearn.linear_model import LogisticRegression
        from sklearn.pipeline import make_pipeline
        from sklearn.preprocessing import StandardScaler
        self.m = make_pipeline(StandardScaler(), LogisticRegression(C=1.0)).fit(np.asarray(F), np.asarray(right).astype(int))

    def __call__(self, f):
        return float(np.clip(self.m.predict_proba([f])[0, 1], .01, .99))


def load():
    if not FILE.is_file():
        return None
    import joblib
    return joblib.load(FILE)
