"""Group similar uploads by their fingerprints (embeddings from evidence.py).

Average-linkage agglomerative clustering on cosine distance: no need to say how many groups
there are, and a file unlike all others stays on its own instead of being forced into a group.
Audio and photos have different fingerprints, so they are grouped separately.

Only *unfamiliar* files are grouped. Known ones are placed on the map and used to report the
nearest known species.
"""
import numpy as np

from evidence import unpack

# Average similarity needed to join a group. Measured on the few public samples in ml/samples:
# audio  same species 0.72-0.76, different species 0.52-0.73 (7 clips, so provisional)
# image  same photo altered 0.90-0.98, different subjects 0.06-0.57
MIN_SIMILARITY = {'audio': 0.74, 'image': 0.70}
MIN_MEMBERS = 2


def _groups(X, kind):
    if len(X) < 2:
        return np.zeros(len(X), dtype=int)
    from sklearn.cluster import AgglomerativeClustering
    return AgglomerativeClustering(n_clusters=None, metric='cosine', linkage='average',
                                   distance_threshold=1 - MIN_SIMILARITY[kind]).fit_predict(X)


def _map(X, left, right):
    """Two main directions of variation (PCA), scaled into the given part of a 100 x 100 map."""
    mid = (left + right) / 2
    if len(X) == 1:
        return [[mid, 50.0]]
    Z = X - X.mean(axis=0)
    U, S, _ = np.linalg.svd(Z, full_matrices=False)
    P = (U * S)[:, :2]
    if P.shape[1] < 2:
        P = np.column_stack([P, np.zeros(len(P))])
    P = P / max(float(np.abs(P).max()), 1e-9)      # one scale for both axes keeps distances comparable
    return [[round(float(mid + x * (right - left) * .42), 2), round(float(50 + y * 38), 2)] for x, y in P]


def cluster(items):
    """items: [{id, kind, embedding, unfamiliar, label}] -> {points, clusters, method}"""
    points, clusters = [], []
    kinds = [k for k in ('audio', 'image') if any(i['kind'] == k for i in items)]
    for n, kind in enumerate(kinds):
        its = [i for i in items if i['kind'] == kind]
        X = np.stack([unpack(i['embedding']) for i in its])
        left, right = (3, 97) if len(kinds) == 1 else [(3, 48), (52, 97)][n]
        member_of = {}
        odd = [j for j, i in enumerate(its) if i['unfamiliar']]
        known = [j for j, i in enumerate(its) if not i['unfamiliar'] and i.get('label')]
        labels = _groups(X[odd], kind) if odd else []
        for g in dict.fromkeys(labels):
            idx = [odd[k] for k, v in enumerate(labels) if v == g]
            if len(idx) < MIN_MEMBERS:
                continue
            sims = X[idx] @ X[idx].T
            nearest = None
            if known:
                s = X[known] @ X[idx].mean(axis=0) / np.linalg.norm(X[idx].mean(axis=0))
                b = int(np.argmax(s))
                nearest = {'label': its[known[b]]['label'], 'similarity': round(float(s[b]), 3)}
            cid = f'C-{len(clusters) + 1:02d}'
            clusters.append({'id': cid, 'kind': kind, 'members': [its[j]['id'] for j in idx],
                             'cohesion': round(float(sims[np.triu_indices(len(idx), 1)].mean()), 3), 'nearest': nearest})
            member_of.update({its[j]['id']: cid for j in idx})
        points += [{'id': i['id'], 'kind': kind, 'x': x, 'y': y, 'cluster': member_of.get(i['id'])}
                   for i, (x, y) in zip(its, _map(X, left, right))]
    return {'points': points, 'clusters': clusters,
            'method': {'algorithm': 'average-linkage agglomerative, cosine', 'min_similarity': MIN_SIMILARITY,
                       'min_members': MIN_MEMBERS}}
