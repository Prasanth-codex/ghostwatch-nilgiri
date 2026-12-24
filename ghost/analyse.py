"""The Ghost Population: what is really disappearing, and what is only no longer detected?

    ml\\.venv\\Scripts\\python ghost\\analyse.py                 # uses ghost/data, needs no internet
    ml\\.venv\\Scripts\\python ghost\\analyse.py --data <folder> # same six files, another folder

Writes the result tables to ghost/out/ and the dashboard's data to js/ghost-data.js.
"""
import argparse
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from clean import DATA, WAVES, load  # noqa: E402
from model import Grid, Occupancy, cross_validate, folds, measures  # noqa: E402

BUDGET, MIN_PER_REGION, BOOTS, DRAWS, SEED = 30, 2, 80, 25, 2026
SURE, LIKELY = .8, .5


def entropy(p):
    p = np.clip(p, 1e-12, 1 - 1e-12)
    return -(p * np.log2(p) + (1 - p) * np.log2(1 - p))


def visit_value(J):
    """Bits learned about "was this species lost?" by finding out whether it is there now.
    J[..., a, b] = P(state a at W0, state b at W3)."""
    lost, never = J[..., 1, 0], J[..., 0, 0]
    gone = lost + never
    return np.maximum(entropy(lost) - gone * entropy(lost / np.maximum(gone, 1e-12)), 0)


def choose_sites(cost, region, value, budget=BUDGET, minimum=MIN_PER_REGION):
    """Exact best set (dynamic programme): the highest total value with cost <= budget and at least `minimum` per region."""
    names = sorted(set(region))
    start = (0,) + (0,) * len(names)
    best = {start: (0.0, ())}
    for i in range(len(cost)):
        r = names.index(region[i])
        for state, (v, picked) in list(best.items()):
            spent = state[0] + int(cost[i])
            if spent > budget:
                continue
            counts = list(state[1:]); counts[r] = min(minimum, counts[r] + 1)
            new = (spent, *counts)
            if new not in best or best[new][0] < v + value[i] - 1e-12:
                best[new] = (v + value[i], picked + (i,))
    full = [x for s, x in best.items() if all(c >= minimum for c in s[1:])]
    if not full:
        raise ValueError(f'no plan fits {budget} units with {minimum} sites in every region')
    return list(max(full, key=lambda x: x[0])[1])


def verdict(seen0, seen3, J):
    """Compare what raw detections say between W0 and W3 with what the model believes."""
    lost, gained, stayed, never = J[1, 0], J[0, 1], J[1, 1], J[0, 0]
    if lost >= SURE:
        return 'genuine_loss'
    if lost >= LIKELY:
        return 'likely_loss'
    if seen0 and not seen3:
        if stayed >= LIKELY:
            return 'ghost_loss'          # went quiet, still there
        if never >= LIKELY:
            return 'false_start'         # the early detection was a false alarm
        return 'unresolved'
    if gained >= LIKELY:
        return 'genuine_gain'
    if seen3 and not seen0:
        if stayed >= LIKELY:
            return 'missed_before'       # was there all along
        if never >= LIKELY:
            return 'phantom_gain'        # the late detection is a false alarm
        return 'unresolved'
    return 'stable' if max(stayed, never) >= LIKELY else 'unresolved'


def trend_verdict(raw, mean, lo, hi):
    if hi < 0:
        return 'hidden_decline' if raw > -.05 else 'genuine_decline'
    if lo > 0:
        return 'hidden_rise' if raw < .05 else 'genuine_rise'
    if abs(raw) >= .1:
        # most of the apparent change disappears once detection is accounted for
        if mean / raw < .5:
            return 'misleading_decline' if raw < 0 else 'misleading_rise'
        return 'unproven_decline' if raw < 0 else 'unproven_rise'
    return 'no_clear_change'


def refit(G, sites, times, rng):
    """Refit on resampled labelled sites; each refit also samples whole histories."""
    for _ in range(times):
        n = np.bincount(rng.integers(0, len(sites), len(sites)), minlength=len(sites))
        yield Occupancy().fit(G, sites, n).predict(G, draws=DRAWS, rng=rng)


def interval_coverage(G, k=5, times=16):
    """How often do the 90% ranges for a region's change contain the true change? Tested on held-out CAL sites."""
    rng = np.random.default_rng(SEED)
    Z = np.zeros((times * DRAWS, *G.shape), dtype=np.int8)
    for test in folds(G, k, SEED):
        z = np.concatenate([r['z'][:, test] for r in refit(G, np.setdiff1d(G.cal, test), times, rng)])
        Z[:, test] = z
    region, inside = G.site_table.region.to_numpy(), []
    for r in np.unique(region):
        m = G.cal[region[G.cal] == r]
        d = Z[:, m][..., 3].mean(1) - Z[:, m][..., 0].mean(1)
        true = G.truth[m][:, :, 3].mean(0) - G.truth[m][:, :, 0].mean(0)
        lo, hi = np.quantile(d, [.05, .95], axis=0)
        inside += list((true >= lo - 1e-9) & (true <= hi + 1e-9))
    return {'inside': int(np.sum(inside)), 'of': len(inside)}


def validate(G, p, J):
    c = G.cal
    y, seen = G.truth[c], G.hits[c] > 0
    lost = (y[:, :, 0] == 1) & (y[:, :, 3] == 0)
    raw_lost = seen[:, :, 0] & ~seen[:, :, 3]
    twice = G.hits[c] > 1        # a stricter simple rule: present only if detected twice
    V = np.array([[verdict(seen[i, k, 0], seen[i, k, 3], J[s, k]) for k in range(G.shape[1])] for i, s in enumerate(c)])
    said = np.isin(V, ['genuine_loss', 'likely_loss'])

    def pr(guess):
        return {'called': int(guess.sum()), 'correct': int((guess & lost).sum()), 'precision': (guess & lost).sum() / max(guess.sum(), 1),
                'recall': (guess & lost).sum() / lost.sum()}
    bins = []
    b = np.clip((p[c] * 10).astype(int), 0, 9)
    for i in range(10):
        if (b == i).any():
            bins.append({'said': p[c][b == i].mean(), 'true': y[b == i].mean(), 'n': int((b == i).sum())})
    region = G.site_table.region.to_numpy()[c]
    err = {'raw': [], 'model': []}
    for r in np.unique(region):
        m = region == r
        true = y[m][:, :, 3].mean(0) - y[m][:, :, 0].mean(0)
        err['raw'].append(abs(seen[m][:, :, 3].mean(0) - seen[m][:, :, 0].mean(0).astype(float) - true))
        err['model'].append(abs(p[c][m][:, :, 3].mean(0) - p[c][m][:, :, 0].mean(0) - true))
    ghost = V == 'ghost_loss'
    won = (y[:, :, 0] == 0) & (y[:, :, 3] == 1)
    raw_won, said_won = ~seen[:, :, 0] & seen[:, :, 3], V == 'genuine_gain'
    # does visiting the chosen sites help more than visiting random ones? (loss map error left after the visits)
    cost, w = G.site_table.audit_cost.to_numpy()[c], G.species_table.conservation_weight.to_numpy()
    val = (visit_value(J[c]) * w).sum(1)
    sq = lambda q: (((q - lost) ** 2) * w).sum(1)
    after = np.where(y[:, :, 3] == 1, 0, J[c][:, :, 1, 0] / np.maximum(J[c][:, :, 1, 0] + J[c][:, :, 0, 0], 1e-12))
    drop = sq(J[c][:, :, 1, 0]) - sq(after)
    rng = np.random.default_rng(SEED)
    rand = [drop[choose_sites(cost, region, rng.random(len(c)))].sum() for _ in range(200)]
    plan = drop[choose_sites(cost, region, val)].sum()
    return {
        'presence': {'model': measures(y, p[c]), 'any_detection': float((seen == y).mean()), 'two_detections': float(((G.hits[c] > 1) == y).mean())},
        'by_wave': [{'wave': w_, 'model': float(((p[c][:, :, t] >= .5) == y[:, :, t]).mean()), 'raw': float((seen[:, :, t] == y[:, :, t]).mean())} for t, w_ in enumerate(WAVES)],
        'loss': {'true': int(lost.sum()), 'model': pr(said), 'sure': pr(V == 'genuine_loss'), 'raw': pr(raw_lost), 'two': pr(twice[:, :, 0] & ~twice[:, :, 3]), 'auc': measures(lost, J[c][:, :, 1, 0])['auc'],
                 'brier': measures(lost, J[c][:, :, 1, 0])['brier']},
        'gain': {'true': int(won.sum()), 'model_called': int(said_won.sum()), 'model_correct': int((said_won & won).sum()),
                 'raw_called': int(raw_won.sum()), 'raw_correct': int((raw_won & won).sum())},
        'ghost': {'called': int(ghost.sum()), 'still_there': int((ghost & (y[:, :, 3] == 1)).sum())},
        'trend_error': {k: float(np.mean(v)) for k, v in err.items()},
        'reliability': bins,
        'field_plan': {'error_removed': float(plan), 'random_mean': float(np.mean(rand)), 'better_than_random': float(np.mean(plan > np.array(rand)))},
    }


def habitat_links(G):
    """How true presence goes with habitat, on the sites with known answers only. The model's own estimates are not used:
    habitat is one of its inputs, so they would agree with habitat partly by construction."""
    from scipy.stats import spearmanr
    y, out = G.truth[G.cal], {'sites': len(G.cal), 'measures': []}
    change = y[:, :, 3].sum(1) - y[:, :, 0].sum(1)
    for name, col in (('canopy', 0), ('disturbance', 2)):
        h = G.hab[G.cal, :, col]
        level = h.mean(1)                                   # one value per site: its waves are not separate evidence
        low, high = level <= np.quantile(level, 1 / 3), level >= np.quantile(level, 2 / 3)
        d = h[:, 3] - h[:, 0]
        rho, pv = spearmanr(d, change)
        r2, p2 = spearmanr(level, y.sum(1).mean(1))
        out['measures'].append({'name': name, 'change_rho': rho, 'change_p': pv, 'level_rho': r2, 'level_p': p2,
                                'low_mean': h[low].mean(), 'high_mean': h[high].mean(), 'low_species': y[low].sum(1).mean(), 'high_species': y[high].sum(1).mean(),
                                'species': [{'id': k, 'low': y[low][:, j].mean(), 'high': y[high][:, j].mean()} for j, k in enumerate(G.species)]})
    return out


def main(data=DATA, out=HERE / 'out', js=HERE.parent / 'js' / 'ghost-data.js', boots=BOOTS):
    D = load(data)
    G = Grid(D)
    S, K, T = G.shape
    region = G.site_table.region.to_numpy()
    weight = G.species_table.conservation_weight.to_numpy()
    print(f'{len(G.cal)} CAL sites, {len(G.blind)} BLIND sites, {len(G.obs):,} usable survey results '
          f'({G.n_silent:,} came from units that recorded nothing)')

    p_cv, J_cv = cross_validate(G, k=10, seed=SEED)
    check = validate(G, p_cv, J_cv)
    check['interval_coverage'] = interval_coverage(G)

    fit = Occupancy().fit(G, G.cal).predict(G)
    p, J = fit['p'].copy(), fit['joint'].copy()
    # CAL rows are reported from the cross-validation, so no site is scored by a model that saw its answers
    p[G.cal], J[G.cal] = p_cv[G.cal], J_cv[G.cal]

    # uncertainty: refit on resampled CAL sites, then sample whole histories from each refit
    rng = np.random.default_rng(SEED)
    P, Z = [], []
    for r in refit(G, G.cal, boots, rng):
        P.append(r['p']); Z.append(r['z'][:, G.blind])
    lo, hi = np.quantile(np.stack(P), [.05, .95], axis=0)
    lo, hi = np.minimum(lo, p), np.maximum(hi, p)
    Z = np.concatenate(Z)                                     # [draw, blind site, species, wave]
    seen = G.hits > 0
    blind = G.blind

    # ---- one row per BLIND site and species
    pairs = []
    for i in blind:
        for k in range(K):
            pairs.append({'site_id': G.sites[i], 'region': region[i], 'species_id': G.species[k],
                          'verdict': verdict(seen[i, k, 0], seen[i, k, 3], J[i, k]),
                          'p_lost': J[i, k, 1, 0], 'p_gained': J[i, k, 0, 1], 'p_stayed': J[i, k, 1, 1], 'p_never': J[i, k, 0, 0],
                          'raw_detected': ''.join(str(int(x)) for x in seen[i, k]),
                          'conservation_weight': int(weight[k])})
    pairs = pd.DataFrame(pairs)
    step = np.argmax(np.stack([((Z[..., t - 1] == 1) & (Z[..., t] == 0) & (Z[..., 0] == 1) & (Z[..., 3] == 0)).mean(0) for t in range(1, T)], -1), -1)
    pairs['likely_lost_between'] = [f'{WAVES[step[a, b]]}-{WAVES[step[a, b] + 1]}' if J[blind[a], b, 1, 0] >= LIKELY else '' for a in range(len(blind)) for b in range(K)]

    # ---- trends per region and species, and richness per region
    trends, rich = [], []
    for r in np.unique(region):
        m = region[blind] == r
        for t in range(T):
            n = Z[:, m][..., t].sum(2).mean(1)
            rich.append({'region': r, 'wave': WAVES[t], 'raw': seen[blind][m][:, :, t].sum(1).mean(), 'model': p[blind][m][:, :, t].sum(1).mean(),
                         'low': np.quantile(n, .05), 'high': np.quantile(n, .95)})
        for k in range(K):
            raw = seen[blind][m][:, k].mean(0)
            d = Z[:, m, k, 3].mean(1) - Z[:, m, k, 0].mean(1)
            mean = p[blind][m][:, k, 3].mean() - p[blind][m][:, k, 0].mean()
            a, b = np.quantile(d, [.05, .95])
            trends.append({'region': r, 'species_id': G.species[k], 'raw_change': raw[3] - raw[0], 'change': mean, 'low': a, 'high': b,
                           'verdict': trend_verdict(raw[3] - raw[0], mean, a, b), 'model_by_wave': [p[blind][m][:, k, t].mean() for t in range(T)],
                           'raw_by_wave': raw.tolist()})

    # ---- which BLIND sites to visit
    cost = np.ceil(G.site_table.audit_cost.to_numpy()).astype(int)      # part units round up, so the budget always holds
    bits = visit_value(J)
    value = (bits * weight).sum(1)
    pick = [int(blind[i]) for i in choose_sites(cost[blind], region[blind], value[blind])]
    plan = pd.DataFrame([{'site_id': G.sites[i], 'region': region[i], 'cost': int(cost[i]), 'value': value[i],
                          'check_first': ' '.join(G.species[k] for k in np.argsort(-bits[i] * weight)[:3]),
                          'expected_losses': J[i, :, 1, 0].sum()} for i in sorted(pick, key=lambda i: -value[i])])

    # ---- regions in order of need
    regions = []
    for r in np.unique(region):
        m = blind[region[blind] == r]
        z = Z[:, region[blind] == r]
        lost_w = ((z[..., 0] == 1) & (z[..., 3] == 0)) * weight
        tot = lost_w.sum((1, 2)) / len(m)
        regions.append({'region': r, 'weighted_loss_per_site': (J[m][:, :, 1, 0] * weight).sum() / len(m), 'low': np.quantile(tot, .05), 'high': np.quantile(tot, .95),
                        'expected_losses': J[m][:, :, 1, 0].sum(), 'sure_or_likely': int(pairs[(pairs.region == r)].verdict.isin(['genuine_loss', 'likely_loss']).sum()),
                        'ghosts': int(((pairs.region == r) & (pairs.verdict == 'ghost_loss')).sum()),
                        'uncertainty_per_site': value[m].mean(), 'silent_share': 1 - G.usable[m].max(1)[:, 2:].sum() / (len(m) * 24)})
    first = max(x['weighted_loss_per_site'] for x in regions); second = max(x['uncertainty_per_site'] for x in regions)
    for x in regions:                                          # equal say for damage and for what is still unknown
        x['priority'] = (x['weighted_loss_per_site'] / first + x['uncertainty_per_site'] / second) / 2
    regions.sort(key=lambda x: -x['priority'])

    # ---- how the monitoring itself changed
    s = D['surveys']
    d = D['detections'].merge(s, on='survey_id').merge(D['reference'], on=['site_id', 'species_id', 'wave'])
    d = d[d.active_minutes > 0]
    effort = []
    for w_ in WAVES:
        q = s[s.wave == w_]; e = d[d.wave == w_]
        effort.append({'wave': w_, 'recorded': (q.active_minutes / q.scheduled_minutes).mean(), 'silent': (q.active_minutes == 0).mean(), 'new_firmware': (q.firmware == 'F2').mean(),
                       'hit_rate': e[e.occupied == 1].reported_detection.mean(), 'false_alarm': e[e.occupied == 0].reported_detection.mean()})
    firmware = [{'firmware': f, 'hit_rate': e[e.occupied == 1].reported_detection.mean(), 'false_alarm': e[e.occupied == 0].reported_detection.mean()}
                for f, e in d[d.wave.isin(['W2', 'W3'])].groupby('firmware')]

    # ---- equipment: which devices were silent or cut short in the last period (6 surveys of each kind per site)
    last = s[s.wave == WAVES[-1]].assign(silent=lambda x: x.active_minutes == 0, share=lambda x: x.active_minutes / x.scheduled_minutes)
    e = last.pivot_table(index='site_id', columns='modality', values='silent', aggfunc='sum')
    equipment = pd.DataFrame({'site_id': e.index, 'region': G.site_table.region.loc[e.index].to_numpy(), 'recorder_silent': e.audio.to_numpy(int), 'camera_silent': e.camera.to_numpy(int),
                              'time_recorded': last.groupby('site_id').share.mean().loc[e.index].to_numpy()})
    equipment = equipment.assign(total=equipment.recorder_silent + equipment.camera_silent).sort_values(['total', 'time_recorded'], ascending=[False, True]).drop(columns='total')

    # ---- files
    out = Path(out); out.mkdir(parents=True, exist_ok=True)
    I = np.indices(G.shape).reshape(3, -1)
    is_cal = np.isin(I[0], G.cal)
    pd.DataFrame({'site_id': np.array(G.sites)[I[0]], 'set': np.where(is_cal, 'CAL', 'BLIND'), 'species_id': np.array(G.species)[I[1]], 'wave': np.array(WAVES)[I[2]],
                  'p_present': p.ravel(), 'low_90': lo.ravel(), 'high_90': hi.ravel(), 'uncertainty_bits': entropy(p).ravel(), 'usable_surveys': G.usable.ravel().astype(int),
                  'raw_detections': G.hits.ravel().astype(int)}).round(4).to_csv(out / 'presence_probability.csv', index=False)
    pairs.sort_values('p_lost', ascending=False).round(4).to_csv(out / 'site_species_verdicts_blind.csv', index=False)
    pd.DataFrame(trends).drop(columns=['model_by_wave', 'raw_by_wave']).round(4).to_csv(out / 'regional_trends_blind.csv', index=False)
    pd.DataFrame(regions).round(4).to_csv(out / 'region_priority.csv', index=False)
    plan.round(4).to_csv(out / 'field_plan.csv', index=False)
    equipment.round(4).to_csv(out / 'equipment_to_check.csv', index=False)
    D['log'].to_csv(out / 'data_repairs.csv', index=False)

    def tidy(x):
        if isinstance(x, dict):
            return {k: tidy(v) for k, v in x.items()}
        if isinstance(x, (list, tuple, np.ndarray)):
            return [tidy(v) for v in x]
        if isinstance(x, (float, np.floating)):
            return round(float(x), 4)
        return int(x) if isinstance(x, np.integer) else x
    check = tidy(check)
    (out / 'validation.json').write_text(json.dumps(check, indent=2), encoding='utf-8')
    table = G.site_table
    payload = tidy({
        'waves': WAVES, 'budget': BUDGET, 'min_per_region': MIN_PER_REGION, 'counts': {'cal': len(G.cal), 'blind': len(blind), 'results': len(G.obs), 'silent': G.n_silent,
                                                                                    'repairs': int(D['log']['count'].sum())},
        'species': [{'id': k, 'guild': r.guild, 'weight': r.conservation_weight, 'audio': r.audio_suitability, 'camera': r.camera_suitability} for k, r in G.species_table.iterrows()],
        'sites': [{'id': G.sites[i], 'region': region[i], 'elevation': int(table.elevation_m.iloc[i]), 'cost': int(cost[i]), 'value': value[i], 'pick': i in pick, 'check': [G.species[k] for k in np.argsort(-bits[i] * weight)[:3]],
                   'p': p[i], 'low': lo[i], 'high': hi[i], 'hits': G.hits[i].astype(int), 'usable': G.usable[i].max(0).astype(int), 'canopy': G.hab[i, :, 0]} for i in blind],
        'pairs': pairs.drop(columns=['region', 'conservation_weight']).to_dict('records'),
        'trends': trends, 'richness': rich, 'regions': regions, 'plan': plan.to_dict('records'), 'effort': effort, 'firmware': firmware, 'equipment': equipment.to_dict('records'),
        'repairs': D['log'].to_dict('records'), 'validation': check, 'habitat': habitat_links(G)})
    if js:
        Path(js).write_text('/* Written by ghost/analyse.py. Do not edit by hand. */\nwindow.GHOST = ' + json.dumps(payload, separators=(',', ':')) + ';\n', encoding='utf-8')
    return {'pairs': pairs, 'plan': plan, 'trends': pd.DataFrame(trends), 'regions': pd.DataFrame(regions), 'validation': check, 'richness': pd.DataFrame(rich),
            'effort': pd.DataFrame(effort), 'G': G, 'p': p, 'joint': J, 'low': lo, 'high': hi, 'value': value}


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--data', default=DATA)
    ap.add_argument('--out', default=HERE / 'out')
    a = ap.parse_args()
    R = main(a.data, a.out)
    pd.set_option('display.width', 200, 'display.max_columns', 30, 'display.max_rows', 60)
    print(json.dumps({k: v for k, v in R['validation'].items() if k != 'reliability'}, indent=1))
    print(R['pairs'].verdict.value_counts().to_string())
    print(R['trends'].drop(columns=['model_by_wave', 'raw_by_wave']).round(2).to_string())
    print(R['richness'].round(2).to_string()); print(R['effort'].round(3).to_string())
    print(R['regions'].round(2).to_string()); print(R['plan'].round(2).to_string()); print('units used', R['plan'].cost.sum())
