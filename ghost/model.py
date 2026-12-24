"""Is a species gone, or just no longer detected? A dynamic occupancy model with false alarms.

Hidden state   z[site, species, wave] = 1 if the species is really there.
  first wave   P(present at W0)        depends on species and habitat
  each step    P(stays), P(arrives)    depend on species, habitat and how the habitat changed
Evidence       every survey gives a detector score. Its weight depends on the conditions it was made in:
  firmware, minutes really recorded, noise, obstruction, rain, time of day, and how well that
  species suits audio or camera. A silent survey from a broken recorder therefore counts for nothing,
  and a hit from trigger-happy firmware counts for less.
The two are combined with the forward-backward algorithm, which gives an exact probability per wave.

All parameters are learned from CAL sites only. BLIND sites never contribute a label.
"""
import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler

from clean import WAVES

EPS = 1e-6
HAB = ['canopy_fraction', 'fragmentation', 'disturbance_index', 'water_availability']


def logit(p):
    p = np.clip(p, EPS, 1 - EPS)
    return np.log(p / (1 - p))


def sigmoid(x):
    return 1 / (1 + np.exp(-np.clip(x, -35, 35)))


class Grid:
    """Arrays indexed [site, species, wave], built once from the cleaned tables."""

    def __init__(self, D):
        self.sites = sorted(D['sites'].site_id)
        self.species = sorted(D['species'].species_id)
        self.si = {s: i for i, s in enumerate(self.sites)}
        self.ki = {s: i for i, s in enumerate(self.species)}
        self.site_table = D['sites'].set_index('site_id').loc[self.sites]
        self.species_table = D['species'].set_index('species_id').loc[self.species]
        S, K, T = len(self.sites), len(self.species), len(WAVES)
        self.shape = (S, K, T)

        # habitat: gaps filled from the same site's other waves, then from the region in that wave
        h = D['habitat'].merge(D['sites'][['site_id', 'region']], on='site_id')
        h = h.set_index(['site_id', 'wave'])[HAB + ['region']].reindex(
            pd.MultiIndex.from_product([self.sites, WAVES], names=['site_id', 'wave']))
        h['region'] = h.region.groupby(level=0).transform('first')
        for c in HAB:
            inside = h[c].groupby(level=0).transform(lambda x: x.interpolate(limit_direction='both'))
            h[c] = inside.fillna(h.groupby(['region', 'wave'])[c].transform('mean')).fillna(h[c].mean())
        self.hab = h[HAB].to_numpy(float).reshape(S, T, len(HAB))

        self.truth = np.full(self.shape, np.nan)
        for r in D['reference'].itertuples():
            self.truth[self.si[r.site_id], self.ki[r.species_id], WAVES.index(r.wave)] = r.occupied
        self.cal = np.where(~np.isnan(self.truth).all(axis=(1, 2)))[0]
        self.blind = np.where(np.isnan(self.truth).all(axis=(1, 2)))[0]

        m = D['detections'].merge(D['surveys'], on='survey_id').merge(D['species'], on='species_id')
        # a unit that recorded nothing says nothing, and neither does a survey with no output
        ok = ~(m.active_minutes == 0) & (m.reported_detection.notna() | m.model_score.notna())
        self.n_silent = int((~ok).sum())
        m = m[ok].reset_index(drop=True)
        self.obs = m
        self.o = (m.site_id.map(self.si).to_numpy(), m.species_id.map(self.ki).to_numpy(), m.wave.map(WAVES.index).to_numpy())
        self.X = self._evidence_features(m)
        self.hits = np.zeros(self.shape)
        np.add.at(self.hits, self.o, m.reported_detection.fillna(0).to_numpy())
        self.usable = np.zeros(self.shape)
        np.add.at(self.usable, self.o, 1)

    @staticmethod
    def _evidence_features(m):
        cam = (m.modality == 'camera').to_numpy(float)
        fit = np.where(cam == 1, m.camera_suitability, m.audio_suitability)
        f2 = (m.firmware == 'F2').to_numpy(float)
        mid = m.groupby(['modality', 'wave'])[['noise_index', 'obstruction_index', 'rain_index']].transform('median')
        noise, obst, rain = (m[c].fillna(mid[c]).fillna(m[c].median()).fillna(0).to_numpy(float) for c in ['noise_index', 'obstruction_index', 'rain_index'])
        frac = (m.active_minutes / m.scheduled_minutes)
        frac = frac.fillna(frac.groupby([m.modality, m.wave]).transform('median')).fillna(frac.median()).fillna(1).to_numpy(float)
        hit = m.reported_detection.fillna((m.model_score >= .55).astype(float)).to_numpy(float)
        typical = m.groupby([hit, 'firmware']).model_score.transform('median')
        score = m.model_score.fillna(typical).to_numpy(float)
        guild = m.guild.to_numpy()
        tod = m.time_of_day.to_numpy()
        active = (((guild == 'nocturnal_mammal') | (guild == 'amphibian')) & (tod == 'night')) | (
            np.isin(guild, ['canopy_bird', 'understory_bird']) & (tod == 'dawn'))
        cond = np.column_stack([cam, 1 - cam, fit, f2, noise * (1 - cam), noise * cam, obst * cam, obst * (1 - cam), rain,
                                np.log(np.clip(frac, .05, 1)), active, tod == 'day'])
        base = np.column_stack([hit, score, score ** 2])
        # the evidence value of a score, and how the conditions change it
        hit_score = base[:, [0]] * base[:, [1]]
        parts = [base, hit_score] + [cond * base[:, [j]] for j in range(2)] + [cond * hit_score, cond]
        return np.column_stack(parts).astype(float)

    def state_features(self, t):
        """Habitat and species columns that explain being present at wave t, or changing on the way into it."""
        S, K, _ = self.shape
        now, before = self.hab[:, t], self.hab[:, max(t - 1, 0)]
        st, sp = self.site_table, self.species_table
        guild = pd.get_dummies(sp.guild).to_numpy(float)
        site = np.column_stack([now, now - before, st.elevation_m / 1000, st.initial_isolation])
        rows = []
        for k in range(K):
            one = np.zeros((S, K)); one[:, k] = 1
            g = guild[k]
            rows.append(np.column_stack([one, site, np.kron(g, site[:, :3]).reshape(S, -1)]))
        return np.stack(rows, axis=1)     # [site, species, feature]


class _Logit:
    def __init__(self, C):
        self.C = C

    def fit(self, X, y, w=None, offset=None):
        self.sc = StandardScaler().fit(X, sample_weight=w)
        self.m = LogisticRegression(C=self.C, max_iter=3000).fit(self.sc.transform(X), y, sample_weight=w)
        return self

    def z(self, X):
        return self.m.decision_function(self.sc.transform(X))


class Occupancy:
    def __init__(self, C_obs=.02, C_state=.1, temper=.8):
        # temper < 1: surveys at one site share conditions, so twelve of them are worth a little less than twelve
        self.C_obs, self.C_state, self.temper = C_obs, C_state, temper

    def fit(self, G, sites, weights=None):
        """sites: row numbers of labelled sites. weights: how often each is drawn in a bootstrap."""
        w = np.zeros(G.shape[0])
        w[sites] = 1 if weights is None else weights
        s, k, t = G.o
        y = G.truth[s, k, t]
        use = (w[s] > 0) & ~np.isnan(y)
        # Scores are compared within a species and wave, so the classifier cannot win by memorising
        # which species are common: the base rate is learned separately and taken off again.
        n1 = np.nansum(G.truth * w[:, None, None], axis=0)
        n = np.sum(~np.isnan(G.truth) * w[:, None, None], axis=0)
        rate = (n1 + 1) / (n + 2)
        bal = np.where(y == 1, .5 / rate[k, t], .5 / (1 - rate[k, t]))
        self.obs = _Logit(self.C_obs).fit(G.X[use], y[use], (w[s] * bal)[use])

        F0 = G.state_features(0)
        i, j = np.where((w > 0)[:, None] & ~np.isnan(G.truth[:, :, 0]))
        self.first = _Logit(self.C_state).fit(F0[i, j], G.truth[i, j, 0], w[i])
        rows = {0: [[], [], []], 1: [[], [], []]}
        for step in range(1, G.shape[2]):
            F = G.state_features(step)
            for a in (0, 1):
                i, j = np.where((w > 0)[:, None] & (G.truth[:, :, step - 1] == a))
                rows[a][0].append(F[i, j]); rows[a][1].append(G.truth[i, j, step]); rows[a][2].append(w[i])
        self.arrive, self.stay = (_Logit(self.C_state).fit(np.concatenate(rows[a][0]), np.concatenate(rows[a][1]),
                                                           np.concatenate(rows[a][2])) for a in (0, 1))
        return self

    def evidence(self, G):
        """log P(scores | present) - log P(scores | absent), summed over the surveys of each cell."""
        out = np.zeros(G.shape)
        np.add.at(out, G.o, self.obs.z(G.X))
        return out * self.temper

    def dynamics(self, G):
        S, K, T = G.shape
        flat = lambda F: F.reshape(S * K, -1)
        p0 = sigmoid(self.first.z(flat(G.state_features(0)))).reshape(S, K)
        A = np.zeros((S, K, T, 2, 2))
        for t in range(1, T):
            F = flat(G.state_features(t))
            for a, m in ((0, self.arrive), (1, self.stay)):
                p = sigmoid(m.z(F)).reshape(S, K)
                A[:, :, t, a, 1], A[:, :, t, a, 0] = p, 1 - p
        return p0, A

    def predict(self, G, draws=0, rng=None):
        """Returns P(present) per wave, the joint P(state at W0, state at W3), and optional sampled histories."""
        S, K, T = G.shape
        L = np.clip(self.evidence(G), -30, 30)
        like = np.stack([np.ones_like(L), np.exp(L)], axis=-1)
        p0, A = self.dynamics(G)
        f = np.zeros((S, K, T, 2)); b = np.ones((S, K, T, 2))
        f[:, :, 0] = np.stack([1 - p0, p0], -1) * like[:, :, 0]
        f[:, :, 0] /= f[:, :, 0].sum(-1, keepdims=True)
        for t in range(1, T):
            f[:, :, t] = np.einsum('ska,skab->skb', f[:, :, t - 1], A[:, :, t]) * like[:, :, t]
            f[:, :, t] /= f[:, :, t].sum(-1, keepdims=True)
        for t in range(T - 2, -1, -1):
            b[:, :, t] = np.einsum('skab,skb->ska', A[:, :, t + 1], like[:, :, t + 1] * b[:, :, t + 1])
            b[:, :, t] /= b[:, :, t].sum(-1, keepdims=True)
        post = f * b
        post /= post.sum(-1, keepdims=True)
        # joint of first and last wave: carry each starting state forward
        J = np.zeros((S, K, 2, 2))
        for a in (0, 1):
            v = np.zeros((S, K, 2)); v[:, :, a] = f[:, :, 0, a]
            for t in range(1, T):
                v = np.einsum('ska,skab->skb', v, A[:, :, t]) * like[:, :, t] / like[:, :, t].max(-1, keepdims=True)
            J[:, :, a] = v
        J /= J.sum((2, 3), keepdims=True)
        out = {'p': post[..., 1], 'joint': J, 'evidence': L}
        if draws:
            z = np.zeros((draws, S, K, T), dtype=np.int8)
            z[..., T - 1] = rng.random((draws, S, K)) < f[:, :, T - 1, 1]
            for t in range(T - 2, -1, -1):
                up = f[:, :, t][None] * np.where(z[..., t + 1, None] == 1, A[:, :, t + 1, :, 1][None], A[:, :, t + 1, :, 0][None])
                z[..., t] = rng.random((draws, S, K)) < up[..., 1] / up.sum(-1)
            out['z'] = z
        return out


def folds(G, k=10, seed=0):
    """Whole sites are held out, balanced over regions."""
    rng = np.random.default_rng(seed)
    region = G.site_table.region.to_numpy()
    which = np.zeros(G.shape[0], int) - 1
    n = 0
    for r in np.unique(region):
        for s in rng.permutation([i for i in G.cal if region[i] == r]):
            which[s] = n % k; n += 1
    return [np.where(which == i)[0] for i in range(k)]


def cross_validate(G, k=10, seed=0, **kw):
    p = np.full(G.shape, np.nan); J = np.full(G.shape[:2] + (2, 2), np.nan)
    for test in folds(G, k, seed):
        r = Occupancy(**kw).fit(G, np.setdiff1d(G.cal, test)).predict(G)
        p[test], J[test] = r['p'][test], r['joint'][test]
    return p, J


def measures(y, p):
    from sklearn.metrics import average_precision_score, roc_auc_score
    y, p = np.asarray(y, float).ravel(), np.clip(np.asarray(p, float).ravel(), EPS, 1 - EPS)
    edges = np.clip((p * 10).astype(int), 0, 9)
    ece = sum(abs(y[edges == b].mean() - p[edges == b].mean()) * (edges == b).mean() for b in range(10) if (edges == b).any())
    return {'accuracy': ((p >= .5) == y).mean(), 'auc': roc_auc_score(y, p), 'average_precision': average_precision_score(y, p),
            'brier': ((p - y) ** 2).mean(), 'log_loss': -(y * np.log(p) + (1 - y) * np.log(1 - p)).mean(), 'calibration_error': ece}
