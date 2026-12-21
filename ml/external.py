"""Internet look-ups for an identified species: GBIF records and a Wikipedia summary.

Only the species name and the site's coordinates (rounded) are sent, never the
uploaded file. Every call has a short timeout and any failure is reported in the
result instead of raised, so a slow or offline internet never breaks an analysis.
"""
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache

import requests

UA = {'User-Agent': 'Canopy-biodiversity-prototype/0.2 (species look-up)'}
TIMEOUT = 6
NEAR_DEG = 0.5  # about 55 km around the site
GBIF = 'https://api.gbif.org/v1'
IUCN = {'LC': 'Least Concern', 'NT': 'Near Threatened', 'VU': 'Vulnerable', 'EN': 'Endangered',
        'CR': 'Critically Endangered', 'EW': 'Extinct in the Wild', 'EX': 'Extinct', 'DD': 'Data Deficient',
        'NE': 'Not Evaluated'}


def _get(url, **params):
    r = requests.get(url, params=params, headers=UA, timeout=TIMEOUT)
    r.raise_for_status()
    return r.json()


@lru_cache(maxsize=512)
def gbif(scientific, lat, lon):
    m = _get(f'{GBIF}/species/match', name=scientific)
    key = m.get('usageKey')
    if not key or m.get('matchType') == 'NONE':
        return {'matched': False}
    out = {'matched': True, 'key': key, 'name': m.get('canonicalName') or m.get('scientificName'),
           'rank': (m.get('rank') or '').lower(), 'family': m.get('family'), 'class': m.get('class'),
           'url': f'https://www.gbif.org/species/{key}'}
    occ = f'{GBIF}/occurrence/search'

    def iucn():
        try:
            cat = _get(f'{GBIF}/species/{key}/iucnRedListCategory').get('code')
            return IUCN.get(cat, cat) if cat else None
        except requests.RequestException:
            return None

    with ThreadPoolExecutor(3) as pool:  # the three look-ups are independent: run them together
        near = pool.submit(_get, occ, taxonKey=key, limit=0,
                           decimalLatitude=f'{lat - NEAR_DEG},{lat + NEAR_DEG}',
                           decimalLongitude=f'{lon - NEAR_DEG},{lon + NEAR_DEG}')
        india = pool.submit(_get, occ, taxonKey=key, country='IN', limit=0)
        cat = pool.submit(iucn)
        out['records_near_site'] = near.result().get('count', 0)
        out['records_in_india'] = india.result().get('count', 0)
        out['iucn'] = cat.result()
    return out


@lru_cache(maxsize=512)
def wikipedia(name):
    r = requests.get(f'https://en.wikipedia.org/api/rest_v1/page/summary/{name.replace(" ", "_")}',
                     headers=UA, timeout=TIMEOUT)
    if r.status_code == 404:
        return None
    r.raise_for_status()
    j = r.json()
    if j.get('type') == 'disambiguation':
        return None
    return {'title': j.get('title'), 'summary': j.get('extract'),
            'image': (j.get('thumbnail') or {}).get('source'),
            'url': ((j.get('content_urls') or {}).get('desktop') or {}).get('page')}


def lookup(scientific, lat, lon):
    lat, lon = round(float(lat), 2), round(float(lon), 2)
    out = {'gbif': None, 'wikipedia': None, 'errors': [], 'out_of_range': None}
    # Wikipedia by the given name starts now, in parallel with GBIF
    pool = ThreadPoolExecutor(1)
    wiki_early = pool.submit(wikipedia, scientific)
    try:
        g = gbif(scientific, lat, lon)
        out['gbif'] = g
        if g.get('matched') and g.get('rank') in ('species', 'subspecies'):
            n = g['records_in_india']
            if n == 0:
                out['out_of_range'] = 'GBIF has no record of this species in India: check the identification.'
            elif n <= 5:
                out['out_of_range'] = (f'GBIF has only {n} record{"s" if n > 1 else ""} of this species in India '
                                       '(possibly captive or mis-identified): check the identification.')
            elif g['records_near_site'] == 0:
                out['out_of_range'] = ('GBIF has no record of this species within about 50 km of the site: '
                                       'a possible range extension that needs review.')
    except requests.RequestException as e:
        out['errors'].append(f'GBIF unavailable ({type(e).__name__})')
    try:
        out['wikipedia'] = wiki_early.result()
        name = (out['gbif'] or {}).get('name')
        if not out['wikipedia'] and name and name != scientific:  # GBIF's accepted name may have a page
            out['wikipedia'] = wikipedia(name)
    except requests.RequestException as e:
        out['errors'].append(f'Wikipedia unavailable ({type(e).__name__})')
    finally:
        pool.shutdown(wait=False)
    return out
