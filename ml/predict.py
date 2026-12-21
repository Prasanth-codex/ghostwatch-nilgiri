"""Run the pretrained models over a folder of audio and/or camera-trap images.

    python ml/predict.py --audio path/to/audio --images path/to/images --out ml/out/predictions.csv

Audio  -> BirdNET (via birdnetlib), restricted to species expected near the
          given location (default: Ooty, Nilgiris).
Images -> SpeciesNet (MegaDetector + species classifier), geofenced to India.

Writes one CSV row per detection:
    file, source, start_s, end_s, label, species_key, common_name, confidence
`file` is the path relative to the folder given, so it lines up with an answer key.
`species_key` is the canonical label (Canopy id where we have one) used by evaluate.py.
"""
import argparse
import csv
import json
import os
import subprocess
import sys
import tempfile
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from engine import AUDIO_EXT, IMAGE_EXT, allowed_species, import_birdnet, speciesnet_item  # noqa: E402
from labels import BIRDNET_PROXIES, NON_ANIMAL, best_key  # noqa: E402

FIELDS = ['file', 'source', 'start_s', 'end_s', 'label', 'species_key', 'common_name', 'confidence']


def files_in(folder, exts):
    root = Path(folder)
    return sorted(p for p in root.rglob('*') if p.is_file() and p.suffix.lower() in exts)


def predict_audio(folder, lat, lon, date, min_conf, use_location):
    import_birdnet()  # so the SpeciesNet run that follows still sees the GPU
    from birdnetlib import Recording
    from birdnetlib.analyzer import Analyzer

    analyzer = Analyzer()
    allowed = allowed_species(lat, lon, date) if use_location else None
    paths = files_in(folder, AUDIO_EXT)
    print(f'[audio] {len(paths)} files', flush=True)
    rows = []
    for i, p in enumerate(paths, 1):
        try:
            if p.stat().st_size == 0:
                raise ValueError('empty file')
            rec = Recording(analyzer, str(p), min_conf=min_conf)
            rec.analyze()
        except Exception as e:  # keep going: one bad file must not stop the run
            print(f'  ! {p.name}: {e}', flush=True)
            continue
        rel = p.relative_to(folder).as_posix()
        for d in rec.detections:
            sci = d['scientific_name']
            key = BIRDNET_PROXIES.get(sci) or best_key(sci, d['common_name'])
            # non-bird classes (Engine, Dog, Human vocal...) are always kept
            if allowed is not None and sci not in allowed and key not in NON_ANIMAL and ' ' in sci:
                continue
            rows.append({
                'file': rel, 'source': 'audio',
                'start_s': d['start_time'], 'end_s': d['end_time'],
                'label': sci,
                'species_key': key,
                'common_name': d['common_name'],
                'confidence': round(float(d['confidence']), 4),
            })
        if i % 10 == 0 or i == len(paths):
            print(f'  {i}/{len(paths)}', flush=True)
    return rows


def predict_images(folder, country, min_conf, det_conf=0.2):
    paths = files_in(folder, IMAGE_EXT)
    print(f'[images] {len(paths)} files', flush=True)
    if not paths:
        return []
    out_json = Path(tempfile.mkdtemp()) / 'speciesnet.json'
    cmd = [sys.executable, '-m', 'speciesnet.scripts.run_model',
           '--folders', str(Path(folder).resolve()),
           '--predictions_json', str(out_json),
           # never stop to ask y/N questions: an unattended run would hang forever
           '--bypass_prompts', '--ignore_existing_predictions', '--noprogress_bars']
    cmd += ['--country', country] if country else ['--nogeofence']
    subprocess.run(cmd, check=True, stdin=subprocess.DEVNULL)
    data = json.loads(out_json.read_text(encoding='utf-8'))
    root = Path(folder).resolve()
    rows = []
    for item in data.get('predictions', []):
        try:
            rel = Path(item['filepath']).resolve().relative_to(root).as_posix()
        except ValueError:
            rel = Path(item['filepath']).name
        found = speciesnet_item(item, det_conf)  # species key -> (confidence, scientific, common)
        if not found:
            print(f"  ! {rel}: {item.get('failures') or 'no result'}", flush=True)
            continue
        for key, (score, sci, common) in found.items():
            if score < min_conf and key != 'blank':
                continue
            rows.append({
                'file': rel, 'source': 'image', 'start_s': '', 'end_s': '',
                'label': sci or common, 'species_key': key, 'common_name': common,
                'confidence': round(score, 4),
            })
    return rows


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--audio', help='folder of audio clips (searched recursively)')
    ap.add_argument('--images', help='folder of camera-trap images (searched recursively)')
    ap.add_argument('--out', default='ml/out/predictions.csv')
    ap.add_argument('--lat', type=float, default=11.41, help='default: Ooty')
    ap.add_argument('--lon', type=float, default=76.70)
    ap.add_argument('--date', help='YYYY-MM-DD recording date, narrows BirdNET to that season')
    ap.add_argument('--no-location', action='store_true', help='do not filter BirdNET species by location')
    ap.add_argument('--country', default='IND', help="ISO-3 country for SpeciesNet geofencing; '' to turn it off")
    ap.add_argument('--det-conf', type=float, default=0.2,
                    help='MegaDetector box confidence needed to count something as present (else the image is blank)')
    ap.add_argument('--min-conf', type=float, default=0.1,
                    help='keep detections at or above this; evaluate.py picks the best cut-off later')
    a = ap.parse_args()
    if not a.audio and not a.images:
        ap.error('give --audio and/or --images')
    for folder in (a.audio, a.images):
        if folder and not Path(folder).is_dir():
            ap.error(f'folder not found: {folder}')

    date = datetime.strptime(a.date, '%Y-%m-%d') if a.date else None
    rows = []
    if a.audio:
        rows += predict_audio(a.audio, a.lat, a.lon, date, a.min_conf, not a.no_location)
    if a.images:
        rows += predict_images(a.images, a.country, a.min_conf, a.det_conf)

    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    with open(a.out, 'w', newline='', encoding='utf-8') as f:
        w = csv.DictWriter(f, fieldnames=FIELDS)
        w.writeheader()
        w.writerows(rows)
    print(f'wrote {len(rows)} detections to {a.out}')


if __name__ == '__main__':
    main()
