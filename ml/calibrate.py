"""Learn from the labelled test set, and measure how well that works on people whose files were not used.

    ml\\.venv\\Scripts\\python ml\\calibrate.py      # writes ml/models/nilgiri.joblib and js/accuracy-data.js

Every figure is out of sample: a photo or recording is scored by a model that never saw any file from that person
(5 folds). "Hidden species" removes a species from the library completely and asks about it anyway: the only right
answer is then "not sure".
"""
import json
import sys
from collections import Counter
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
from evidence import unpack  # noqa: E402
from labels import NILGIRI_MAMMALS, best_key, lineage  # noqa: E402
from local_id import (FILE, KNOWN_AT, SOUND_FROM, Calibrated, Library, Space, logit, lookalikes, photo_features, sound_features, taxon_match, unit)  # noqa: E402

SET = Path(__file__).parent / 'testset'
OUT = Path(__file__).parent.parent / 'js' / 'accuracy-data.js'


def load(kind):
    rows = {}
    for line in open(SET / f'raw_{kind}.jsonl', encoding='utf-8'):
        r = json.loads(line)
        if 'error' not in r['result']:
            rows[r['file']] = r
    return list(rows.values())


def folds(groups, y, n=5):
    from sklearn.model_selection import GroupKFold
    return list(GroupKFold(n).split(np.zeros(len(y)), y, groups))


def reliability(p, right, edges=(0, .2, .4, .6, .8, 1.01)):
    out = []
    for a, b in zip(edges, edges[1:]):
        m = (p >= a) & (p < b)
        if m.sum():
            out.append({'said': round(float(p[m].mean()), 3), 'true': round(float(right[m].mean()), 3), 'n': int(m.sum())})
    return out


def gap(bins):
    return round(sum(abs(b['said'] - b['true']) * b['n'] for b in bins) / sum(b['n'] for b in bins), 3)


def similarity_quality(X, y, who):
    """Chance that two files of one species, by different people, are more alike than two of different species."""
    from sklearn.metrics import roc_auc_score
    i, j = np.triu_indices(len(y), 1)
    m = who[i] != who[j]
    return round(float(roc_auc_score((y[i] == y[j])[m], (X @ X.T)[i, j][m])), 3)


def group(X, cut):
    from sklearn.cluster import AgglomerativeClustering
    return AgglomerativeClustering(n_clusters=None, metric='cosine', linkage='average', distance_threshold=1 - cut).fit_predict(X)


def pick_cut(X, y):
    """Similarity needed to join a group: best match to the true species (adjusted Rand index) among cuts whose
    groups are at least 90% pure. A group that mixes species misleads a reviewer more than one split in two."""
    from sklearn.metrics import adjusted_rand_score
    runs = [(c, group(X, c)) for c in np.arange(.04, .9, .04)]
    pure = [r for r in runs if purity(y, r[1])[0] >= .9] or runs[-1:]
    return float(max(pure, key=lambda r: adjusted_rand_score(y, r[1]))[0])


def purity(t, lab):
    """-> (share of grouped files that belong to their group's main species, share of files in a group)"""
    multi = [g for g in set(lab) if (lab == g).sum() > 1]
    n = sum((lab == g).sum() for g in multi)
    return sum(Counter(t[lab == g]).most_common(1)[0][1] for g in multi) / max(n, 1), n / len(t)


def group_quality(E, y, fit, old=None, old_cut=None):
    """The cut is chosen on half of the species and tried on the other half, 12 times over. Purity: share of grouped
    files that belong to their group's main species. old/old_cut: the previous fingerprints and cut, on the same halves."""
    from sklearn.metrics import adjusted_rand_score
    out = {'after': [], 'before': []}
    for s in range(12):
        names = np.random.default_rng(s).permutation(sorted(set(y)))
        a = np.isin(y, names[::2])
        space = fit(E[a])
        runs = {'after': group(space(E[~a]), pick_cut(space(E[a]), y[a]))}
        if old is not None:
            runs['before'] = group(unit(old[~a]), old_cut)
        for k, lab in runs.items():
            t = y[~a]
            out[k].append((adjusted_rand_score(t, lab), *purity(t, lab)))
    return {k: dict(zip(('rand_index', 'purity', 'grouped'), np.round(np.mean(v, axis=0), 3).tolist())) for k, v in out.items() if v}


def photos():
    R = load('image')
    y = np.array([r['scientific'] for r in R])
    who = np.array([r['person'] for r in R])
    fam = np.array([r['familiar'] == '1' for r in R])
    X = np.stack([unpack(r['result']['evidence']['embedding']) for r in R])
    said = [(r['result']['top'] or {}).get('scientific') or (r['result']['top'] or {}).get('key') or '' for r in R]
    said = ['' if 'cv result' in s else s for s in said]
    lin = lineage(set(y[fam]))
    check = lookalikes(set(y[fam]), NILGIRI_MAMMALS, {**lineage(NILGIRI_MAMMALS), **lin})
    F, right, src, owner, sure = [], [], [], [], []

    def ask(lib, i, kind):
        name, p, sim = lib(X[i])
        F.append(photo_features(p, sim, taxon_match(name, said[i], lin)))
        right.append(name == y[i])
        src.append(kind)
        owner.append(who[i])
        sure.append(F[-1][2] == 1 or name.lower() not in check)      # see local_id.lookalikes

    f = np.where(fam)[0]
    for tr, te in folds(who[f], y[f]):
        lib = Library(X[f][tr], y[f][tr])
        for i in f[te]:
            ask(lib, i, 'familiar')
    for s in sorted(set(y[fam])):
        lib = Library(X[fam & (y != s)], y[fam & (y != s)])
        for i in np.where(y == s)[0]:
            ask(lib, i, 'hidden')
    full = Library(X[fam], y[fam])
    for i in np.where(~fam)[0]:
        ask(full, i, 'unfamiliar')
    F, right, src, owner = np.array(F), np.array(right), np.array(src), np.array(owner)
    p = np.zeros(len(F))
    for tr, te in folds(owner, right):
        cal = Calibrated(F[tr], right[tr])
        p[te] = [cal(f_) for f_ in F[te]]
    is_fam = src == 'familiar'
    old_known = np.array([r['result']['status'] == 'known' for r in R])
    old_right = np.array([r['result']['top'] is not None and r['result']['top']['key'] == best_key(r['scientific'], r['common']) for r in R])
    bins = reliability(p[is_fam], right[is_fam])
    known = (p >= KNOWN_AT) & np.array(sure)
    per = [{'species': s, 'common': next(r['common'] for r in R if r['scientific'] == s), 'n': int((y[f] == s).sum()),
            'before': int(old_right[y == s].sum())} for s in sorted(set(y[fam]))]
    order = np.concatenate([f[te] for _, te in folds(who[f], y[f])])
    for q in per:
        q['after'] = int(sum(right[k] for k, i in enumerate(order) if y[i] == q['species']))
    rep = {
        'files': int(fam.sum()), 'species': len(set(y[fam])), 'people': len(set(who[fam])),
        'top1': {'before': round(float(old_right[fam].mean()), 3), 'after': round(float(right[is_fam].mean()), 3)},
        'known': {'before': {'n': int(old_known[fam].sum()), 'right': int((old_known & old_right)[fam].sum())},
                  'after': {'n': int((known & is_fam).sum()), 'right': int((known & is_fam & right).sum())}},
        'hidden': {'n': int((src == 'hidden').sum()), 'accepted': int((known & (src == 'hidden')).sum())},
        'unfamiliar': {'n': int((~fam).sum()), 'groups': 'frogs and lizards', 'accepted': int((known & (src == 'unfamiliar')).sum()),
                       'accepted_before': int(old_known[~fam].sum())},
        'reliability': bins, 'gap': gap(bins), 'per_species': per,
    }
    # SpeciesNet alone, for species that are not in the library
    sp = [i for i in range(len(R)) if ' ' in said[i]]
    sn = Calibrated([[float(logit(R[i]['result']['top']['confidence']))] for i in sp],
                    [said[i].lower() == y[i].lower() for i in sp])
    old = np.stack([unpack(r['result']['evidence']['supervised']) for r in R])
    rep['similarity'] = {'before': similarity_quality(unit(old[fam]), y[fam], who[fam]), 'after': similarity_quality(unit(X[fam]), y[fam], who[fam])}
    rep['groups'] = group_quality(X[fam], y[fam], lambda _: unit, old[fam], .70)
    keep = {'library': full, 'common': {r['scientific']: r['common'] for r in R}, 'examples': dict(Counter(y[fam].tolist())),
             'lineage': lin, 'check': check, 'calibrated': Calibrated(F, right), 'speciesnet': sn, 'space': None, 'cut': pick_cut(unit(X[fam]), y[fam])}
    return rep, keep


def windows_of(res):
    top = res['top']['key'] if res['top'] else None
    return sum(1 for d in res['detections'] if d['key'] == top and d['confidence'] >= .3)


def sounds():
    R = load('audio')
    y = np.array([r['scientific'] for r in R])
    who = np.array([r['person'] for r in R])
    fam = np.array([r['familiar'] == '1' for r in R])
    X = np.stack([unpack(r['result']['evidence']['supervised']) for r in R])

    def same(r):
        t = r['result']['top']
        return bool(t) and (t['key'] == best_key(r['scientific'], r['common'])
                            or t['common'].lower().replace('gray', 'grey') == r['common'].lower().replace('gray', 'grey'))
    right = np.array([same(r) for r in R])
    usable = np.array([bool(r['result']['top']) and r['result']['top']['species_level'] and not r['result']['out_of_area']
                       and r['result']['habitat'] is not None and r['result']['top']['confidence'] >= SOUND_FROM for r in R])
    F = np.array([sound_features(r['result']['top']['confidence'], (r['result']['habitat'] or {}).get('score'), windows_of(r['result']))
                  if u else [0, 0, 0] for r, u in zip(R, usable)])
    p = np.zeros(len(R))
    u = np.where(usable)[0]
    for tr, te in folds(who[u], right[u]):
        cal = Calibrated(F[u][tr], right[u][tr])
        p[u[te]] = [cal(f) for f in F[u][te]]
    raw = np.array([(r['result']['top'] or {}).get('confidence', 0) for r in R])
    old_known = np.array([r['result']['status'] == 'known' for r in R])
    known = old_known      # requiring p as well was tried: 76 right of 87 instead of 98 of 112, no more precise
    heard = np.array([same(r) or any(o['key'] == best_key(r['scientific'], r['common']) for o in ((r['result']['others'] or {}).get('species') or [])) for r in R])
    bins, raw_bins = reliability(p[usable & fam], right[usable & fam]), reliability(raw[usable & fam], right[usable & fam])
    space = Space(X)
    many = fam & np.array([Counter(y[fam])[v] >= 4 for v in y])
    rep = {
        'files': int(fam.sum()), 'species': len(set(y[fam])), 'people': len(set(who[fam])),
        'top1': round(float(right[fam].mean()), 3), 'heard': round(float(heard[fam].mean()), 3),
        'known': {'before': {'n': int(old_known[fam].sum()), 'right': int((old_known & right)[fam].sum())},
                  'after': {'n': int((known & fam).sum()), 'right': int((known & fam & right).sum())}},
        'unfamiliar': {'n': int((~fam).sum()), 'groups': 'frogs', 'accepted': int(known[~fam].sum()), 'accepted_before': int(old_known[~fam].sum())},
        'reliability': bins, 'gap': gap(bins), 'gap_before': gap(raw_bins),
        'similarity': {'before': similarity_quality(unit(X[fam]), y[fam], who[fam]), 'after': similarity_quality(space(X)[fam], y[fam], who[fam])},
        'groups': group_quality(X[many], y[many], Space, X[many], .74),
    }
    return rep, {'calibrated': Calibrated(F[u], right[u]), 'space': space, 'cut': pick_cut(space(X[many]), y[many])}


def main():
    a, ka = photos()
    b, kb = sounds()
    rep = {'photos': a, 'sounds': b}
    if '--dry' not in sys.argv:
        import joblib
        joblib.dump({'image': ka, 'audio': kb}, FILE, compress=3)
        OUT.write_text('/* Written by ml/calibrate.py. Do not edit. */\nwindow.ACCURACY = ' + json.dumps(rep) + ';\n', encoding='utf-8', newline='\n')
    print(json.dumps(rep, indent=1))
    print('need agreement', sorted(ka['check']))
    print('cuts', ka['cut'], kb['cut'])


if __name__ == '__main__':
    main()
