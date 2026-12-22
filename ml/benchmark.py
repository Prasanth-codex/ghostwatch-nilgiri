"""Run the pipeline over ml/testset once and keep the raw answers, so calibration and scoring are quick to repeat.

    ml\\.venv\\Scripts\\python ml\\fetch_testset.py              # collect the files (about 400 MB)
    ml\\.venv\\Scripts\\python ml\\benchmark.py --kind image      # run the models (resumes where it stopped)
    ml\\.venv\\Scripts\\python ml\\benchmark.py --kind audio
    ml\\.venv\\Scripts\\python ml\\calibrate.py                  # fit and report
"""
import argparse
import csv
import json
import sys
import time
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
SET = Path(__file__).parent / 'testset'


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--kind', choices=['audio', 'image'], required=True)
    ap.add_argument('--seconds', type=float, default=100, help='stop after this long; run again to continue')
    a = ap.parse_args()
    from engine import Engine
    t0 = time.time()
    e = Engine(audio=a.kind == 'audio', images=a.kind == 'image', external=False)
    out = SET / f'raw_{a.kind}.jsonl'
    done = {json.loads(line)['file'] for line in open(out, encoding='utf-8')} if out.exists() else set()
    todo = [r for r in csv.DictReader(open(SET / 'truth.csv', encoding='utf-8')) if r['kind'] == a.kind and r['file'] not in done]
    n = 0
    with open(out, 'a', encoding='utf-8') as f:
        for r in todo:
            if time.time() - t0 > a.seconds:
                break
            day = datetime.strptime(r['date'], '%Y-%m-%d') if r['date'] else None
            try:
                x = e.analyze(SET / r['file'], float(r['lat']), float(r['lon']), day, evidence=True, raw=True)
                x['evidence'].pop('spectrogram', None)
                x['evidence'].pop('peaks', None)
            except ValueError as err:
                x = {'error': str(err)}
            f.write(json.dumps({**r, 'result': x}) + '\n')
            f.flush()
            n += 1
    print(f'{a.kind}: {n} done, {len(todo) - n} left, {time.time() - t0:.0f}s')


if __name__ == '__main__':
    main()
