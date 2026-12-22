"""Second input for Adaption: translate each hand-written advice text exactly, instead of answering the situation again.
The first run (run1_rejected.csv) rewrote the advice itself and was not used."""
import csv
from pathlib import Path

from make_cases import CASES

ASK = ('Translate the advice below from English into simple, everyday Tamil for forest field staff in Tamil Nadu. '
       'Translate every sentence, in the same order. Do not add, remove or change any instruction or warning. '
       'Reply with the Tamil translation only.\n\nAdvice: ')

if __name__ == '__main__':
    with open(Path(__file__).parent / 'translate_cases.csv', 'w', newline='', encoding='utf-8') as f:
        w = csv.writer(f)
        w.writerow(['case_id', 'prompt'])
        w.writerows((k, ASK + d) for k, _, d in CASES)
    print(len(CASES), 'texts')
