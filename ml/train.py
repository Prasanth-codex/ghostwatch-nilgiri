"""Train a small Nilgiri classifier on labelled data (e.g. the organisers' dataset).

    python ml/train.py --audio data/audio --truth data/answers.csv
    python ml/train.py --images data/images --truth-folders data/images     # labels = sub-folder names

For each file it extracts an embedding (see embed.py), checks the classifier with
k-fold cross-validation (every file is scored by a model that never saw it), then
fits on everything and saves ml/models/head_<audio|image>.joblib. The analysis
service (server/app.py) and engine.py pick the head up automatically on start.

Only files with exactly one label are used. Classes with fewer than --min-per-class
examples are left out (reported), because they cannot be cross-validated.
"""
import argparse
import json
import sys
import time
from collections import Counter
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
from engine import AUDIO_EXT, IMAGE_EXT  # noqa: E402
from evaluate import read_truth_csv, read_truth_folders  # noqa: E402
from labels import load_alias_file  # noqa: E402

MODELS = Path(__file__).parent / 'models'


def files_in(folder, exts):
    root = Path(folder)
    return sorted(p for p in root.rglob('*') if p.is_file() and p.suffix.lower() in exts)


def labelled(folder, exts, truth):
    """Pair media files with single labels, matching by relative path or by bare name."""
    root = Path(folder)
    by_path = {k.replace('\\', '/').lower(): v for k, v in truth.items()}
    by_stem = {}
    for k, v in truth.items():
        by_stem.setdefault(Path(k.replace('\\', '/')).stem.lower(), []).append(v)
    pairs, multi, missing = [], 0, 0
    for p in files_in(root, exts):
        rel = p.relative_to(root).as_posix().lower()
        labs = by_path.get(rel)
        if labs is None:
            hits = by_stem.get(p.stem.lower(), [])
            labs = hits[0] if len(hits) == 1 else None
        if labs is None:
            missing += 1
        elif len(labs) != 1:
            multi += 1
        else:
            pairs.append((p, next(iter(labs))))
    return pairs, multi, missing


def cached_embeddings(kind, pairs, compute):
    MODELS.mkdir(exist_ok=True)
    cache_file = MODELS / f'cache_{kind}.npz'
    cache = {}
    if cache_file.is_file():
        z = np.load(cache_file, allow_pickle=True)
        cache = dict(zip(z['keys'].tolist(), z['vecs']))
    X, y, bad = [], [], 0
    for i, (p, lab) in enumerate(pairs, 1):
        key = f'{p.resolve()}|{p.stat().st_mtime_ns}|{p.stat().st_size}'
        if key not in cache:
            try:
                cache[key] = compute(p)
            except Exception as e:
                print(f'  ! {p.name}: {e}')
                bad += 1
                continue
        X.append(cache[key])
        y.append(lab)
        if i % 25 == 0 or i == len(pairs):
            print(f'  embedded {i}/{len(pairs)}', flush=True)
    if cache:
        np.savez(cache_file, keys=np.array(list(cache), dtype=object), vecs=np.stack(list(cache.values())))
    return np.stack(X) if X else np.zeros((0, 1)), np.array(y), bad


def train(kind, X, y, min_per_class, folds):
    from sklearn.linear_model import LogisticRegression
    from sklearn.metrics import accuracy_score, precision_recall_fscore_support
    from sklearn.model_selection import StratifiedKFold, cross_val_predict
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import StandardScaler

    from embed import Head

    counts = Counter(y)
    keep = {c for c, n in counts.items() if n >= min_per_class}
    dropped = {c: n for c, n in counts.items() if c not in keep}
    if dropped:
        print(f'  left out (fewer than {min_per_class} examples): {dropped}')
    mask = np.array([c in keep for c in y])
    X, y = X[mask], y[mask]
    if len(keep) < 2:
        sys.exit(f'{kind}: need at least 2 classes with {min_per_class}+ examples each; have {dict(counts)}')

    model = make_pipeline(StandardScaler(), LogisticRegression(max_iter=3000, class_weight='balanced', C=0.5))
    k = max(2, min(folds, min(Counter(y).values())))
    pred = cross_val_predict(model, X, y, cv=StratifiedKFold(k, shuffle=True, random_state=0))
    p, r, f, n = precision_recall_fscore_support(y, pred, zero_division=0)
    classes = sorted(set(y))
    report = {
        'files': int(len(y)), 'classes': len(classes), 'folds': k,
        'accuracy': float(accuracy_score(y, pred)),
        'precision_macro': float(np.mean(p)), 'recall_macro': float(np.mean(r)),
        'per_class': {c: {'precision': float(p[i]), 'recall': float(r[i]), 'n': int(n[i])} for i, c in enumerate(classes)},
        'left_out': dropped, 'trained_at': time.strftime('%Y-%m-%d %H:%M'),
    }
    print(f"\n{kind}: {k}-fold cross-validation on {len(y)} files, {len(classes)} classes")
    print(f"  accuracy {report['accuracy']:.1%}   precision (macro) {report['precision_macro']:.1%}   "
          f"recall (macro) {report['recall_macro']:.1%}")
    for c in classes:
        pc = report['per_class'][c]
        print(f"    {c[:30]:30} n={pc['n']:4}  precision {pc['precision']:6.1%}  recall {pc['recall']:6.1%}")

    model.fit(X, y)
    return Head(model, model.classes_, kind, report, X=X, y=y)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--audio')
    ap.add_argument('--images')
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument('--truth', help='answer-key CSV (same formats as evaluate.py)')
    g.add_argument('--truth-folders', help='folder whose sub-folder names are the labels')
    ap.add_argument('--file-col')
    ap.add_argument('--label-col')
    ap.add_argument('--aliases')
    ap.add_argument('--min-per-class', type=int, default=3)
    ap.add_argument('--folds', type=int, default=5)
    ap.add_argument('--dry-run', action='store_true', help='cross-validate and report, but do not save the head')
    a = ap.parse_args()
    if not a.audio and not a.images:
        ap.error('give --audio and/or --images')
    for folder in (a.audio, a.images):
        if folder and not Path(folder).is_dir():
            ap.error(f'folder not found: {folder}')

    aliases = load_alias_file(a.aliases) if a.aliases else None
    truth = (read_truth_csv(a.truth, a.file_col, a.label_col, aliases) if a.truth
             else read_truth_folders(a.truth_folders, aliases))

    from engine import Engine
    eng = Engine(audio=bool(a.audio), images=bool(a.images), external=False)
    MODELS.mkdir(exist_ok=True)
    for kind, folder, exts in (('audio', a.audio, AUDIO_EXT), ('image', a.images, IMAGE_EXT)):
        if not folder:
            continue
        pairs, multi, missing = labelled(folder, exts, truth)
        print(f'[{kind}] {len(pairs)} labelled files ({multi} with several labels skipped, '
              f'{missing} not in the answer key)')
        if not pairs:
            continue
        if kind == 'audio':
            from embed import audio_embedding
            bn = eng.birdnet()
            X, y, bad = cached_embeddings(kind, pairs, lambda p: audio_embedding(bn, p))
        else:
            from embed import best_box, image_embedding
            out = eng.speciesnet().predict(filepaths=[str(p) for p, _ in pairs], country=eng.country,
                                           run_mode='multi_thread', progress_bars=False)
            boxes = {Path(it['filepath']).resolve(): best_box(it) for it in (out or {}).get('predictions', [])}
            X, y, bad = cached_embeddings(kind, pairs, lambda p: image_embedding(p, boxes.get(p.resolve())))
        if bad:
            print(f'  {bad} files could not be read and were skipped')
        if len(y) == 0:
            print(f'  no {kind} files could be embedded; nothing to train')
            continue
        head = train(kind, X, y, a.min_per_class, a.folds)
        if a.dry_run:
            print('  dry run: head not saved')
            continue
        import joblib
        dest = MODELS / f'head_{kind}.joblib'
        joblib.dump(head, dest)
        (MODELS / f'head_{kind}.report.json').write_text(json.dumps(head.cv_report, indent=2), encoding='utf-8')
        print(f'  saved {dest} (restart the analysis service to use it)')


if __name__ == '__main__':
    main()
