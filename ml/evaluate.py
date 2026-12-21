"""Score predictions.csv against the organisers' answer key.

    python ml/evaluate.py --pred ml/out/predictions.csv --truth answers.csv
    python ml/evaluate.py --pred ml/out/predictions.csv --truth-folders data/images   # label = folder name

Answer key CSV: one row per file and label (several rows, or labels joined
with ';' or '|', for files with several species). Column names are detected:
    file column : file, filename, filepath, path, image, audio, clip, id ...
    label column: label, species, class, common_name, scientific_name, category ...
Override with --file-col / --label-col. Map unusual label names with
--aliases aliases.csv (rows: their_name,canopy_or_scientific_name).

Scoring is per file: a file's predicted labels are the species detected in it
at or above the confidence cut-off. Reports precision, recall, F1 overall and
per species, a cut-off sweep, top-1 accuracy when every file has one true
label, and the most common confusions.
"""
import argparse
import csv
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from labels import canonical, load_alias_file, NON_ANIMAL  # noqa: E402

FILE_COLS = ['file', 'filename', 'file_name', 'filepath', 'file_path', 'path', 'image', 'image_id',
             'image_name', 'audio', 'audio_file', 'clip', 'recording', 'id', 'name']
LABEL_COLS = ['label', 'labels', 'species', 'species_id', 'class', 'class_name', 'category', 'common_name',
              'scientific_name', 'taxon', 'answer', 'ground_truth', 'truth', 'target']
MEDIA_EXT = {'.wav', '.mp3', '.flac', '.ogg', '.m4a', '.aac', '.wma',
             '.jpg', '.jpeg', '.png', '.bmp', '.tif', '.tiff', '.webp'}


def pick(cols, wanted, given):
    if given:
        if given not in cols:
            sys.exit(f'column {given!r} not in {cols}')
        return given
    low = {c.lower().strip(): c for c in cols}
    for w in wanted:
        if w in low:
            return low[w]
    sys.exit(f'could not find a column among {wanted}; columns are {cols}. Use --file-col/--label-col.')


def open_csv(path):
    if not Path(path).is_file():
        sys.exit(f'file not found: {path}')
    f = open(path, newline='', encoding='utf-8-sig', errors='replace')
    sample = f.read(4096)
    f.seek(0)
    try:
        dialect = csv.Sniffer().sniff(sample, delimiters=',;\t')
    except csv.Error:
        dialect = csv.excel
    r = csv.DictReader(f, dialect=dialect)
    if not r.fieldnames:
        sys.exit(f'{path} is empty')
    r.fieldnames = [c.strip() for c in r.fieldnames]
    return f, r


def read_truth_csv(path, file_col, label_col, aliases):
    truth = defaultdict(set)
    f, r = open_csv(path)
    with f:
        fc = pick(r.fieldnames, FILE_COLS, file_col)
        lc = pick(r.fieldnames, LABEL_COLS, label_col)
        for row in r:
            name = (row.get(fc) or '').strip()
            if not name:
                continue
            truth[name]  # a file with an empty label still counts (it should have no detections)
            for lab in str(row.get(lc) or '').replace('|', ';').split(';'):
                if lab.strip():
                    truth[name].add(canonical(lab, aliases))
    if not truth:
        sys.exit(f'no labelled files found in {path}')
    return truth


def read_truth_folders(root, aliases):
    root = Path(root)
    if not root.is_dir():
        sys.exit(f'folder not found: {root}')
    truth = {}
    for p in root.rglob('*'):
        if p.is_file() and p.suffix.lower() in MEDIA_EXT:
            truth[p.relative_to(root).as_posix()] = {canonical(p.parent.name, aliases)}
    if not truth:
        sys.exit(f'no audio or image files under {root}')
    return truth


def read_pred(path, aliases):
    pred = defaultdict(dict)  # file -> {key: best confidence}
    f, r = open_csv(path)
    with f:
        fc = pick(r.fieldnames, ['file'] + FILE_COLS, None)
        kc = next((c for c in ('species_key', 'label', 'common_name') if c in r.fieldnames), None)
        if not kc:
            sys.exit(f'{path} has no species_key/label column; columns are {r.fieldnames}')
        bad = 0
        for row in r:
            name, lab = (row.get(fc) or '').strip(), (row.get(kc) or '').strip()
            if not name or not lab:
                continue
            try:
                c = float(row.get('confidence') or 1)
            except ValueError:
                bad += 1
                continue
            k = canonical(lab, aliases)
            pred[name][k] = max(c, pred[name].get(k, 0))
        if bad:
            print(f'  skipped {bad} prediction rows with an unreadable confidence')
    return pred


def match_key(name, mode):
    p = Path(name.replace('\\', '/'))
    if mode == 'stem':
        return p.stem.lower()
    return p.as_posix().lower()


def merge(d, mode):
    out, clash = {}, 0
    for k, v in d.items():
        mk = match_key(k, mode)
        if mk in out:
            clash += 1
            out[mk] = out[mk] | v if isinstance(v, set) else {**out[mk], **{x: max(c, out[mk].get(x, 0)) for x, c in v.items()}}
        else:
            out[mk] = v
    return out, clash


def align(truth, pred):
    """Line files up by relative path, or by bare file name if paths differ."""
    for mode in ('path', 'stem'):
        t, tc = merge(truth, mode)
        p, _ = merge(pred, mode)
        if len(set(t) & set(p)) >= 0.5 * max(1, min(len(t), len(p))) or mode == 'stem':
            if tc:
                print(f'  warning: {tc} answer-key files share a name with another file once folders are '
                      f'ignored; their labels were merged. Keep the same folder layout to avoid this.')
            return t, p, mode


def score(t, p, cut, drop):
    per = defaultdict(lambda: Counter())
    confusions = Counter()
    for f, true in t.items():
        true = {x for x in true if x not in drop}
        guess = {k for k, c in p.get(f, {}).items() if c >= cut and k not in drop}
        for k in guess & true:
            per[k]['tp'] += 1
        for k in guess - true:
            per[k]['fp'] += 1
        for k in true - guess:
            per[k]['fn'] += 1
        wrong = guess - true
        for tk in true - guess:
            for gk in (wrong or {'(missed)'}):
                confusions[(tk, gk)] += 1
        if not true:
            for gk in wrong:
                confusions[('(nothing there)', gk)] += 1
    tot = sum(per.values(), Counter())
    return per, tot, confusions


def prf(c):
    p = c['tp'] / (c['tp'] + c['fp']) if c['tp'] + c['fp'] else 0.0
    r = c['tp'] / (c['tp'] + c['fn']) if c['tp'] + c['fn'] else 0.0
    f = 2 * p * r / (p + r) if p + r else 0.0
    return p, r, f


def top1(t, p, drop):
    ok = n = 0
    for f, true in t.items():
        true = {x for x in true if x not in drop}
        if len(true) != 1:
            continue
        n += 1
        cands = {k: c for k, c in p.get(f, {}).items() if k not in drop}
        if cands and max(cands, key=cands.get) in true:
            ok += 1
    return ok, n


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--pred', required=True)
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument('--truth', help='answer key CSV')
    g.add_argument('--truth-folders', help='folder whose sub-folder names are the labels')
    ap.add_argument('--file-col')
    ap.add_argument('--label-col')
    ap.add_argument('--aliases', help="CSV 'their_name,canopy_or_scientific_name'")
    ap.add_argument('--cut', type=float, help='confidence cut-off to report in detail (default: best F1 from the sweep)')
    ap.add_argument('--species-only', action='store_true', help='ignore blank / human / vehicle / noise labels')
    ap.add_argument('--json', help='also write the report as JSON here')
    a = ap.parse_args()

    aliases = load_alias_file(a.aliases) if a.aliases else None
    truth = read_truth_csv(a.truth, a.file_col, a.label_col, aliases) if a.truth else read_truth_folders(a.truth_folders, aliases)
    pred = read_pred(a.pred, aliases)
    t, p, mode = align(truth, pred)
    drop = set(NON_ANIMAL) if a.species_only else set()

    matched = len(set(t) & set(p))
    print(f'answer key: {len(t)} files   predictions: {len(p)} files   matched by {mode}: {matched}')
    missing = len(set(t) - set(p))
    if missing:
        print(f'  {missing} answer-key files have no detections at all (counted as misses)')
    extra = len(set(p) - set(t))
    if extra:
        print(f'  {extra} predicted files are not in the answer key (ignored)')

    print('\ncut-off sweep        precision  recall    F1')
    sweep = []
    for cut in [x / 20 for x in range(2, 20)]:
        _, tot, _ = score(t, p, cut, drop)
        pr, rc, f1 = prf(tot)
        sweep.append({'cut': cut, 'precision': pr, 'recall': rc, 'f1': f1})
        print(f'  {cut:4.2f}              {pr:7.1%}  {rc:7.1%}  {f1:6.3f}')
    cut = a.cut if a.cut is not None else max(sweep, key=lambda s: s['f1'])['cut']

    per, tot, conf = score(t, p, cut, drop)
    pr, rc, f1 = prf(tot)
    macro = [prf(c)[0] for c in per.values() if c['tp'] + c['fp']]
    print(f'\nAT CUT-OFF {cut:.2f}')
    print(f'  precision (micro) {pr:.1%}   recall {rc:.1%}   F1 {f1:.3f}   '
          f"(TP {tot['tp']}, FP {tot['fp']}, FN {tot['fn']})")
    if macro:
        print(f'  precision (macro, mean over species) {sum(macro) / len(macro):.1%}')
    ok, n = top1(t, p, drop)
    if n:
        print(f'  top-1 accuracy on single-label files: {ok}/{n} = {ok / n:.1%}')

    print('\nper species                         TP    FP    FN  precision  recall')
    for k, c in sorted(per.items(), key=lambda kv: -(kv[1]['tp'] + kv[1]['fn'])):
        sp, sr, _ = prf(c)
        print(f"  {k[:32]:32} {c['tp']:5} {c['fp']:5} {c['fn']:5}   {sp:7.1%}  {sr:7.1%}")

    if conf:
        print('\nmost common mistakes (true -> predicted)')
        for (tk, gk), nn in conf.most_common(10):
            print(f'  {nn:4}  {tk} -> {gk}')

    if a.json:
        Path(a.json).write_text(json.dumps({
            'cut': cut, 'precision': pr, 'recall': rc, 'f1': f1, 'counts': dict(tot),
            'top1': {'correct': ok, 'files': n}, 'sweep': sweep,
            'per_species': {k: {**dict(c), 'precision': prf(c)[0], 'recall': prf(c)[1]} for k, c in per.items()},
            'confusions': [{'true': tk, 'pred': gk, 'n': nn} for (tk, gk), nn in conf.most_common(50)],
        }, indent=2), encoding='utf-8')
        print(f'\nreport written to {a.json}')


if __name__ == '__main__':
    main()
