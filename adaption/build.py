"""Hand-written English + Adaption's Tamil translation (adaption/translated.csv) -> js/advice-data.js, after checks.
Stops if a text is missing or looks wrong. Corrections made after reading the Tamil are kept in
adaption/corrections.json ({case_id: Tamil text}), so they are visible and survive a rebuild."""
import csv
import json
import re
from pathlib import Path

from make_cases import CASES

HERE = Path(__file__).parent
sentences = lambda s: len(re.findall(r'[.!?](?:\s|$)', s))


def main():
    with open(HERE / 'translated.csv', encoding='utf-8-sig', newline='') as f:
        tamil = {r['case_id']: r['enhanced_completion'].strip() for r in csv.DictReader(f)}
    fixes = HERE / 'corrections.json'
    tamil.update(json.loads(fixes.read_text(encoding='utf-8')) if fixes.exists() else {})
    bad, out = [], {}
    for k, _, en in CASES:
        ta = tamil.get(k, '')
        if not re.search('[\u0b80-\u0bff]', ta):
            bad.append(f'{k}: no Tamil')
        elif not .7 * len(en) <= len(ta) <= 2.5 * len(en):
            bad.append(f'{k}: length {len(ta)} against {len(en)} in English')
        elif sentences(ta) != sentences(en):
            bad.append(f'{k}: {sentences(ta)} sentences against {sentences(en)} in English')
        elif re.search(r'[A-Za-z*#<>]{2,}|\d', ta):
            bad.append(f'{k}: English words, markup or numbers left in')
        out[k] = {'en': en, 'ta': ta}
    if bad:
        raise SystemExit('\n'.join(bad))
    (HERE.parent / 'js' / 'advice-data.js').write_text(
        '/* Written by adaption/build.py. English by hand; Tamil translated with Adaption. */\n'
        f'window.ADVICE = {json.dumps(out, ensure_ascii=False, indent=1)};\n', encoding='utf-8')
    print(len(out), 'cases in English and Tamil')


if __name__ == '__main__':
    main()
