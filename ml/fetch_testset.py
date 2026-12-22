"""Collect a labelled test set of South Indian wildlife from iNaturalist (openly licensed files only).

    ml\\.venv\\Scripts\\python ml\\fetch_testset.py

Research-grade observations (several people agreed on the species) from the southern Western Ghats and
nearby. Recordings were uploaded after July 2023 and photos after July 2025: later than the training data of
BirdNET 2.4 (released June 2023) and SpeciesNet (2025), so the models should not have seen them.
"familiar" species are ones the models have a name for; "unfamiliar" groups (frogs, insects, reptiles) are ones
the model for that kind of file cannot name to species, so the only right answer is "not sure".
Files stay in ml/testset, which is ignored by git and never published. truth.csv keeps the licence and credit.
"""
import csv
import hashlib
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import requests

OUT = Path(__file__).parent / 'testset'
API = 'https://api.inaturalist.org/v1/observations'
SINCE = {'audio': '2023-07-01', 'image': '2025-07-01'}
BOX = dict(swlat=8, swlng=74.5, nelat=14.5, nelng=79)
LICENCES = 'cc0,cc-by,cc-by-nc,cc-by-sa,cc-by-nc-sa'
CAP_MB = {'audio': 260, 'image': 130}
MAX_FILE = {'audio': 4e6, 'image': 2e6}
UA = {'User-Agent': 'wildlife-model-evaluation/1.0'}

FAMILIAR = {
    'audio': ['Pavo cristatus', 'Gallus sonneratii', 'Myophonus horsfieldii', 'Eudynamys scolopaceus', 'Pycnonotus jocosus',
              'Pycnonotus cafer', 'Psilopogon viridis', 'Psilopogon haemacephalus', 'Orthotomus sutorius', 'Copsychus saularis',
              'Dicrurus paradiseus', 'Culicicapa ceylonensis', 'Hierococcyx varius', 'Cuculus micropterus', 'Halcyon smyrnensis',
              'Vanellus indicus', 'Pellorneum ruficeps', 'Pomatorhinus horsfieldii', 'Acridotheres tristis', 'Spilopelia chinensis',
              'Montecincla cachinnans', 'Eumyias albicaudatus', 'Phylloscopus trochiloides', 'Prinia socialis', 'Parus cinereus'],
    'image': ['Nilgiritragus hylocrius', 'Bos gaurus', 'Rusa unicolor', 'Axis axis', 'Elephas maximus', 'Panthera pardus',
              'Panthera tigris', 'Cuon alpinus', 'Melursus ursinus', 'Sus scrofa', 'Macaca radiata', 'Semnopithecus johnii',
              'Ratufa indica', 'Funambulus palmarum', 'Pavo cristatus', 'Gallus sonneratii', 'Lepus nigricollis', 'Urva smithii'],
}
UNFAMILIAR = {
    'audio': ['Raorchestes', 'Pseudophilautus', 'Minervarya', 'Duttaphrynus', 'Polypedates', 'Microhylidae', 'Orthoptera', 'Cicadidae',
              'Semnopithecus', 'Ratufa', 'Macaca'],
    'image': ['Raorchestes', 'Calotes', 'Salea', 'Hemidactylus', 'Papilionidae', 'Araneae', 'Trimeresurus', 'Odonata'],
}
PER = {('audio', True): 11, ('audio', False): 12, ('image', True): 12, ('image', False): 12}


def query(kind, name, n):
    what = 'sounds' if kind == 'audio' else 'photos'
    p = {what: 'true', 'taxon_name': name, 'quality_grade': 'research', 'created_d1': SINCE[kind], 'per_page': 100,
         'order_by': 'votes', 'captive': 'false', f'{"sound" if kind == "audio" else "photo"}_license': LICENCES, **BOX}
    for attempt in range(3):
        r = requests.get(API, params=p, headers=UA, timeout=30)
        if r.status_code != 429:
            break
        time.sleep(10)
    r.raise_for_status()
    rows, per_person = [], {}
    for o in r.json()['results']:
        if not o.get('taxon') or o['taxon'].get('rank_level', 99) > 10:      # species level only
            continue
        who = str(o['user']['id'])
        if per_person.get(who, 0) >= 3:      # no single recorder or camera may dominate a species
            continue
        m = (o.get(what) or [None])[0]
        if not m or (m.get('license_code') or '') not in LICENCES.split(','):
            continue
        url = m.get('file_url') if kind == 'audio' else m['url'].replace('/square.', '/large.')
        ext = url.split('?')[0].rsplit('.', 1)[-1].lower()
        if ext not in (('wav', 'mp3') if kind == 'audio' else ('jpg', 'jpeg', 'png')):   # m4a needs ffmpeg
            continue
        lat, lon = (o.get('location') or '11.41,76.7').split(',')
        rows.append({'kind': kind, 'id': o['id'], 'group': name, 'scientific': ' '.join(o['taxon']['name'].split()[:2]),
                     'common': o['taxon'].get('preferred_common_name', ''), 'lat': lat, 'lon': lon,
                     'date': o.get('observed_on') or '', 'person': hashlib.sha256(who.encode()).hexdigest()[:10],
                     'licence': m['license_code'], 'credit': m.get('attribution', ''), 'url': url, 'ext': ext})
        per_person[who] = per_person.get(who, 0) + 1
        if len(rows) == n:
            break
    return rows


def fetch(row, download=True):
    p = OUT / row['kind'] / f"{row['id']}.{row['ext']}"
    if not p.exists():
        if not download:
            return None
        try:
            r = requests.get(row['url'], headers=UA, timeout=60)
            r.raise_for_status()
        except requests.RequestException:
            return None
        if not 5000 < len(r.content) <= MAX_FILE[row['kind']]:
            return None
        p.write_bytes(r.content)
    return {**row, 'file': f"{row['kind']}/{p.name}", 'bytes': p.stat().st_size}


def main():
    """Saves after every species, so it can be stopped and run again; finished species are skipped.
    --labels-only looks up labels for files already here and downloads nothing."""
    download = '--labels-only' not in sys.argv
    path = OUT / 'truth.csv'
    kept = list(csv.DictReader(open(path, encoding='utf-8'))) if path.exists() else []
    have = {(r['kind'], r['group']) for r in kept}
    for kind in ('audio', 'image'):
        (OUT / kind).mkdir(parents=True, exist_ok=True)
        total = sum(f.stat().st_size for f in (OUT / kind).iterdir())
        for familiar, name in [(1, n) for n in FAMILIAR[kind]] + [(0, n) for n in UNFAMILIAR[kind]]:
            if (kind, name) in have or (download and total > CAP_MB[kind] * 1e6):
                continue
            rows = [{**r, 'familiar': familiar} for r in query(kind, name, PER[kind, bool(familiar)])]
            with ThreadPoolExecutor(6) as pool:
                got = [r for r in pool.map(lambda r: fetch(r, download), rows) if r]
            total += sum(r['bytes'] for r in got) if download else 0
            kept += [r for r in got if r['file'] not in {k['file'] for k in kept}]
            print(f'{kind:6}{name:28}{len(got):4}{total / 1e6:8.0f} MB', flush=True)
            if kept:
                with open(path, 'w', newline='', encoding='utf-8') as f:
                    w = csv.DictWriter(f, fieldnames=['file', *[k for k in kept[0] if k not in ('file', 'ext')]], extrasaction='ignore')
                    w.writeheader()
                    w.writerows(kept)
            time.sleep(1)      # iNaturalist asks for about one request a second
    print(len(kept), 'files')


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()
