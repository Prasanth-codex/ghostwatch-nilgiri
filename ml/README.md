# GhostWatch AI: ML pipeline

Pretrained models, plus a small layer learned from local examples (`calibrate.py`):
- **Audio** → BirdNET (birdnetlib), species limited to what is expected around Ooty.
- **Camera-trap images** → SpeciesNet (MegaDetector + species classifier), geofenced to India.

Everything runs in its own Python 3.11 environment at `ml/.venv` (the system Python 3.14 is too new for these libraries).
Run the commands from the `prototype` folder.

## When the organisers' data arrives

1. Put it somewhere, e.g. `ml/data/audio/`, `ml/data/images/`, and their answer key at `ml/data/answers.csv`.
2. Predict (either flag alone is fine):
   ```
   ml\.venv\Scripts\python ml\predict.py --audio ml\data\audio --images ml\data\images --out ml\out\predictions.csv
   ```
   If you know the recording dates, add `--date 2026-12-19` to narrow BirdNET to that season.
   If they recorded somewhere other than the Nilgiris, pass `--lat` / `--lon`.
3. Score:
   ```
   ml\.venv\Scripts\python ml\evaluate.py --pred ml\out\predictions.csv --truth ml\data\answers.csv --json ml\out\report.json
   ```
   - Labels are in sub-folders instead of a CSV? Use `--truth-folders ml\data\images`.
   - Their label names don't match (codes, odd spellings)? Make `aliases.csv` with rows `their_name,scientific_name` and pass `--aliases aliases.csv`.
   - They only care about animals? Add `--species-only` to ignore blank / human / vehicle / noise.
   - The report sweeps the confidence cut-off: **a higher cut-off gives higher precision but lower recall.** Pick the cut-off that matches how they score.

## Uploads on the live site (analysis service)

Uploads on https://ghostwatch-nilgiri.vercel.app are analysed by `server/app.py`, running on Modal
(`server/modal_app.py`), so no laptop has to stay on. To set it up (`server\.venv` is a separate environment):

    ml\.venv\Scripts\python -m venv server\.venv
    server\.venv\Scripts\python -m pip install modal
    server\.venv\Scripts\modal setup
    server\.venv\Scripts\modal deploy server\modal_app.py

Put the printed address in `js/config.js` (`analysisUrl`) and redeploy the site. Run the last command again after
changing code in `ml/` or `server/`. The service sleeps after 10 quiet minutes and wakes on the next request.

**Backup: from a laptop.** This starts the service, opens a free Cloudflare quick tunnel, writes its address into
`js/config.js` and redeploys the site. Keep the window open; the address changes on every start:

    ml\.venv\Scripts\python scripts\go_live.py

To use a classifier trained on labelled data, run `ml/train.py` (see `--help`), then restart
`go_live.py`. The classifier steps aside for anything unlike its training data.

## Local layer (optional, recommended)

Without these files the service still runs, on BirdNET, SpeciesNet and ResNet-50 fingerprints.

1. Put `dinov2_vits14_pretrain.pth` (88 MB, https://dl.fbaipublicfiles.com/dinov2/dinov2_vits14/dinov2_vits14_pretrain.pth) in `ml/models/ssl/`.
2. `python ml/fetch_testset.py` downloads the labelled iNaturalist files, `python ml/benchmark.py --kind audio` and `--kind image` analyse them.
3. `python ml/calibrate.py` writes `ml/models/nilgiri.joblib` and the accuracy table on the site.

## Files
- `ssl_embed.py`, `local_id.py`: self-supervised photo fingerprints; species library, sound space, measured confidence.
- `predict.py`: runs the models and writes one row per detection.
- `evaluate.py`: precision / recall / F1 overall and per species, cut-off sweep, top-1 accuracy, common mistakes.
- `labels.py`: maps every name a model or answer key might use onto one key (Canopy's species ids where we have them).

## Tests
```
ml\.venv\Scripts\python -m unittest discover -s ml/tests -v
```
71 tests: label spellings, odd answer-key formats, missing/corrupt/empty/truncated files, paths that differ,
friendly errors, the upload service, clustering, and real model runs on `ml/samples` (sample files are not in the repository). Sample result: images 9/9 correct (100% precision).

## Known gaps
- **BirdNET has no class for the Nilgiri laughingthrush, Nilgiri pipit or Nilgiri wood pigeon.**
  - Laughingthrush: BirdNET's Palani laughingthrush is counted as Nilgiri (the only *Montecincla* in the Nilgiris).
  - Nilgiri pipit: will most likely come out as Paddyfield pipit. Expect misses here.
  - Wood pigeon: no stand-in.
- BirdNET's own location filter drops the Nilgiri flycatcher and the sholakilis near Ooty, so `predict.py` adds them back (`ALWAYS_ALLOW` in `labels.py`).
- No frog model: the Nilgiri bush frog will not be recognised.
- If a species scores badly, the organisers' labelled examples can be used to fine-tune on top of these models.
- Model weights are cached in `%USERPROFILE%\.cache\kagglehub` after the first run; a cut-off download leaves a broken file. Delete it and re-run.
