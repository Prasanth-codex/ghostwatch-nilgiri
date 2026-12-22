# Field advice in English and Tamil, with Adaption

The site shows a short "What to do next" beside each result, in English or Tamil. The Tamil was translated with [Adaption](https://adaptionlabs.ai) (Adaptive Data).

1. [`make_cases.py`](make_cases.py): 30 situations the site can show, with English advice drafted for this project. No organisers' data and nothing about users.
2. **Run 1, rejected.** Adaption was asked to improve the advice and translate it. It answered the situations afresh, dropped some warnings (a privacy warning on photos of people, for example) and returned no English. The output is kept in [`run1_rejected.csv`](run1_rejected.csv) and is not used.
3. **Run 2, used.** [`make_translation.py`](make_translation.py) asks for an exact translation only. Output: [`translated.csv`](translated.csv). All 30 kept their sentences and warnings.
4. [`corrections.json`](corrections.json): 18 of the 30 were then reworded where a word was wrong for this setting ("privacy" had become "uniqueness"). The corrections were made with an AI assistant; a fluent Tamil reader has not yet checked the texts.
5. [`build.py`](build.py) checks every text (present, in Tamil, same number of sentences, sensible length) and writes `js/advice-data.js`. [`js/advice.js`](../js/advice.js) picks the text for each result.

The texts are stored in the site, so nothing calls Adaption while the site is in use. Each run cost 1 credit.
