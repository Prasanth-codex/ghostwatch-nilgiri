"""Load the six Ghost Population files and repair them. Every repair is counted, none is silent.

Rules
  ids and categories   trimmed and put in one letter case ("site-092", " W3 " -> SITE-092, W3)
  missing              "", NA, NULL and similar all become missing
  indices (0..1)       values outside the range are sensor faults (-0.25, 1.27): treated as missing, not clipped
  model_score          "19.93%" -> 0.1993; outside 0..1 -> missing
  event_count          negative -> missing
  active_minutes       below 0 or above the scheduled minutes -> missing
  duplicates           same key repeated: one row is kept, taking the first non-missing value of each column
Missing survey conditions are never guessed from the answer key; model.py fills them with the typical value for that device and period.
Rows that name an unknown site, species or period are dropped and counted. A file that cannot be used stops the run with a plain message.
"""
from pathlib import Path

import numpy as np
import pandas as pd

DATA = Path(__file__).resolve().parent / 'data'
WAVES = ['W0', 'W1', 'W2', 'W3']
MISSING = {'', 'NA', 'N/A', 'NULL', 'NONE', 'NAN'}


class Log:
    def __init__(self):
        self.rows = []

    def add(self, file, issue, n, action):
        if n:
            self.rows.append({'file': file, 'issue': issue, 'count': int(n), 'action': action})


WAVES = ('W0', 'W1', 'W2', 'W3')
COLUMNS = {
    'sites': ['site_id', 'region', 'elevation_m', 'initial_canopy', 'initial_isolation', 'audit_cost'],
    'species': ['species_id', 'guild', 'audio_suitability', 'camera_suitability', 'conservation_weight'],
    'habitat_by_wave': ['site_id', 'wave', 'canopy_fraction', 'fragmentation', 'disturbance_index', 'water_availability'],
    'surveys': ['survey_id', 'site_id', 'wave', 'replicate', 'firmware', 'modality', 'time_of_day', 'scheduled_minutes',
                'active_minutes', 'noise_index', 'obstruction_index', 'rain_index'],
    'detector_outputs': ['survey_id', 'species_id', 'reported_detection', 'model_score', 'event_count'],
    'reference_occupancy': ['site_id', 'species_id', 'wave', 'occupied'],
}


def _read(folder, name):
    try:
        d = pd.read_csv(Path(folder) / f'{name}.csv', dtype=str, keep_default_na=False, encoding='utf-8-sig')
    except (FileNotFoundError, pd.errors.EmptyDataError):
        raise SystemExit(f'{name}.csv is missing or empty.') from None
    gone = [c for c in COLUMNS[name] if c not in d]
    if gone:
        raise SystemExit(f"{name}.csv has no column {', '.join(gone)}.")
    if not len(d):
        raise SystemExit(f'{name}.csv has a header but no rows.')
    return d


def _known(d, col, allowed, file, log):
    """Drop rows whose id is not in the reference list, and count them."""
    bad = ~d[col].isin(allowed)
    log.add(file, f'{col}: not in the study', bad.sum(), 'dropped')
    return d[~bad].reset_index(drop=True)


def _required(d, cols, file):
    for c in cols:
        if d[c].isna().any():
            raise SystemExit(f"{file}: {c} is missing for {', '.join(d.loc[d[c].isna(), d.columns[0]].head(5))}. It is needed and cannot be guessed.")


def _text(d, cols, file, log, lower=()):
    for c in cols:
        new = d[c].str.strip()
        new = new.str.lower() if c in lower else new.str.upper()
        log.add(file, f'{c}: stray spaces or mixed letter case', (new != d[c]).sum(), 'normalised')
        d[c] = new


def _number(d, c, file, log, lo=None, hi=None):
    s = d[c].str.strip()
    gone = s.str.upper().isin(MISSING)
    log.add(file, f'{c}: missing (blank, NA or NULL)', gone.sum(), 'kept as missing')
    pct = s.str.endswith('%')
    log.add(file, f'{c}: written as a percentage', pct.sum(), 'divided by 100')
    v = pd.to_numeric(s.str.rstrip('%').mask(gone), errors='coerce')
    v = v.where(~pct, v / 100)
    log.add(file, f'{c}: not a number', (v.isna() & ~gone).sum(), 'treated as missing')
    bad = pd.Series(False, index=v.index)
    if lo is not None:
        bad |= v < lo
    if hi is not None:
        bad |= v > hi
    log.add(file, f'{c}: impossible value', bad.sum(), 'treated as missing')
    d[c] = v.mask(bad)


def _dedupe(d, key, file, log):
    dup = d.duplicated(key, keep=False)
    if not dup.any():
        return d.reset_index(drop=True)
    extra = d.duplicated(key).sum()
    clash = d[dup].groupby(key).nunique().gt(1).any(axis=1).sum()
    log.add(file, 'repeated rows', extra, 'merged into one')
    log.add(file, 'repeated rows that disagree', clash, 'first non-missing value kept')
    return d.groupby(key, sort=False, as_index=False).first()


def load(folder=DATA):
    if not (Path(folder) / 'surveys.csv').exists():
        raise SystemExit(f'Put the six organiser CSV files in {folder}, or pass --data <folder>.')
    log = Log()
    sites = _read(folder, 'sites')
    _text(sites, ['site_id', 'region'], 'sites.csv', log)
    for c, lo, hi in [('elevation_m', 0, 9000), ('initial_canopy', 0, 1), ('initial_isolation', 0, 1), ('audit_cost', 0, None)]:
        _number(sites, c, 'sites.csv', log, lo, hi)
    sites = _dedupe(sites, ['site_id'], 'sites.csv', log)
    _required(sites, ['elevation_m', 'initial_canopy', 'initial_isolation', 'audit_cost'], 'sites.csv')

    species = _read(folder, 'species')
    _text(species, ['species_id', 'guild'], 'species.csv', log, lower=('guild',))
    for c in ['audio_suitability', 'camera_suitability']:
        _number(species, c, 'species.csv', log, 0, 1)
    _number(species, 'conservation_weight', 'species.csv', log, 0)
    species = _dedupe(species, ['species_id'], 'species.csv', log)
    _required(species, ['audio_suitability', 'camera_suitability', 'conservation_weight'], 'species.csv')

    habitat = _read(folder, 'habitat_by_wave')
    _text(habitat, ['site_id', 'wave'], 'habitat_by_wave.csv', log)
    for c in ['canopy_fraction', 'fragmentation', 'disturbance_index', 'water_availability']:
        _number(habitat, c, 'habitat_by_wave.csv', log, 0, 1)
    habitat = _dedupe(habitat, ['site_id', 'wave'], 'habitat_by_wave.csv', log)

    surveys = _read(folder, 'surveys')
    _text(surveys, ['survey_id', 'site_id', 'wave', 'firmware', 'modality', 'time_of_day'], 'surveys.csv', log,
          lower=('modality', 'time_of_day'))
    _number(surveys, 'replicate', 'surveys.csv', log, 1)
    _number(surveys, 'scheduled_minutes', 'surveys.csv', log, 0)
    _number(surveys, 'active_minutes', 'surveys.csv', log, 0)
    over = surveys.active_minutes > surveys.scheduled_minutes
    log.add('surveys.csv', 'active_minutes: longer than scheduled', over.sum(), 'treated as missing')
    surveys['active_minutes'] = surveys.active_minutes.mask(over)
    for c in ['noise_index', 'obstruction_index', 'rain_index']:
        _number(surveys, c, 'surveys.csv', log, 0, 1)
    surveys = _dedupe(surveys, ['survey_id'], 'surveys.csv', log)
    for col, allowed in [('site_id', sites.site_id), ('wave', WAVES), ('modality', ('audio', 'camera'))]:
        surveys = _known(surveys, col, allowed, 'surveys.csv', log)
    parts = surveys.survey_id.str.extract(r'^(SITE-\d+)-(W\d)-V(\d+)$')
    log.add('surveys.csv', 'survey_id does not match its site, wave or replicate',
            ((parts[0] != surveys.site_id) | (parts[1] != surveys.wave) | (parts[2].astype(float) != surveys.replicate)).sum(), 'reported only')

    det = _read(folder, 'detector_outputs')
    _text(det, ['survey_id', 'species_id'], 'detector_outputs.csv', log)
    r = det.reported_detection.str.strip().str.upper()
    log.add('detector_outputs.csv', 'reported_detection: written as true or false', r.isin(['TRUE', 'FALSE']).sum(), 'converted to 1 or 0')
    det['reported_detection'] = r.replace({'TRUE': '1', 'FALSE': '0'})
    _number(det, 'reported_detection', 'detector_outputs.csv', log, 0, 1)
    _number(det, 'model_score', 'detector_outputs.csv', log, 0, 1)
    _number(det, 'event_count', 'detector_outputs.csv', log, 0)
    det = _dedupe(det, ['survey_id', 'species_id'], 'detector_outputs.csv', log)
    lost = ~det.survey_id.isin(surveys.survey_id)
    log.add('detector_outputs.csv', 'no matching survey', lost.sum(), 'dropped')
    det = _known(det[~lost].reset_index(drop=True), 'species_id', species.species_id, 'detector_outputs.csv', log)

    ref = _read(folder, 'reference_occupancy')
    _text(ref, ['site_id', 'species_id', 'wave'], 'reference_occupancy.csv', log)
    _number(ref, 'occupied', 'reference_occupancy.csv', log, 0, 1)
    ref = _dedupe(ref, ['site_id', 'species_id', 'wave'], 'reference_occupancy.csv', log)
    for col, allowed in [('site_id', sites.site_id), ('species_id', species.species_id), ('wave', WAVES)]:
        ref = _known(ref, col, allowed, 'reference_occupancy.csv', log)
    unclear = ~ref.occupied.isin([0, 1])
    log.add('reference_occupancy.csv', 'occupied: neither 0 nor 1', unclear.sum(), 'dropped')
    ref = ref[~unclear].reset_index(drop=True)
    ref['occupied'] = ref.occupied.astype(int)
    return {'sites': sites, 'species': species, 'habitat': habitat, 'surveys': surveys, 'detections': det,
            'reference': ref, 'log': pd.DataFrame(log.rows)}
