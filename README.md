# Canopy: AI-assisted biodiversity monitoring for the Nilgiri Biosphere

> **Summary for reviewers**
> Canopy is a working web platform plus an AI pipeline that turns acoustic-recorder clips and camera-trap photos from the Nilgiris into verified species observations.
> Pretrained wildlife models (BirdNET, MegaDetector + SpeciesNet) make the first pass. The Canopy dashboard routes uncertain, out-of-range and unknown detections to the right human expert, enforces role-based data safety in the database, and keeps every decision with its evidence. Upload a recording or photo and it is analysed by the real models, appears on the dashboard with its own spectrogram or photo, and is grouped with similar unknowns. Until then the dashboard shows a clearly labelled sample season of invented data; the two are never mixed.
> Every claim below points to the file that implements it.

**Live demo:** https://canopy-nilgiri.vercel.app

---

## Contents
1. [Problem](#1-problem)
2. [Solution at a glance](#2-solution-at-a-glance)
3. [AI pipeline](#3-ai-pipeline)
4. [Evaluation and results](#4-evaluation-and-results)
5. [Product features (with code evidence)](#5-product-features-with-code-evidence)
6. [Data safety and access control](#6-data-safety-and-access-control)
7. [How this meets the judging criteria](#7-how-this-meets-the-judging-criteria)
8. [Limitations](#8-limitations)
9. [How to run](#9-how-to-run)
10. [Project structure](#10-project-structure)
11. [Roadmap](#11-roadmap)

---

## 1. Problem

Field teams in the Nilgiri Biosphere Reserve collect thousands of hours of audio and tens of thousands of camera-trap images each season. Manual review takes months. Fully automatic classifiers fail in four specific ways:

| Failure | Example in the Nilgiris | Consequence |
|---|---|---|
| Endemics are rare in training data | Nilgiri pipit confused with Paddyfield pipit | Wrong species records |
| Field noise looks like detections | Rain on housings, Avalanche–Emerald road traffic, wind, false triggers | False positives |
| Unknown species are forced into known labels | Unidentified *Raorchestes* frog calls | Possible new taxa are hidden |
| Sensitive locations leak | Exact leopard coordinates shown to all users | Poaching risk |

## 2. Solution at a glance

```
 audio clips ──► BirdNET, location-filtered to the Nilgiris ───────┐
                                                                   ├─► predictions with confidence (ml/predict.py)
 camera traps ─► MegaDetector + SpeciesNet, geofenced to India ────┘               │
                                                                                   ▼
          scored against labelled data (ml/evaluate.py)        Canopy web platform
          precision · recall · F1 · per species · confusions   review queue · evidence · unknown clusters
                                                               out-of-range flags · role-based access
```

**Design principle:** AI does most of the work, and humans decide only where the AI is uncertain. Nothing uncertain enters the record unreviewed.

## 3. AI pipeline

Implemented in [`ml/`](ml/).

| Step | Method | File |
|---|---|---|
| Audio classification | BirdNET (via `birdnetlib`), species list restricted by latitude/longitude (default: Ooty 11.41 N, 76.70 E) and optional date | [`ml/predict.py`](ml/predict.py), `predict_audio` |
| Camera-trap detection + classification | MegaDetector finds animals / people / vehicles; SpeciesNet names the species; geofenced to India (`--country IND`) | [`ml/predict.py`](ml/predict.py), `predict_images` |
| Noise and non-animal handling | Blank, human, vehicle and noise outcomes kept as their own labels, never forced into a species | [`ml/labels.py`](ml/labels.py), `NON_ANIMAL` |
| Name harmonisation | Scientific names, common names, old synonyms (e.g. *Trochalopteron* → *Montecincla*) and Canopy IDs all map to one key | [`ml/labels.py`](ml/labels.py), `CANOPY_SPECIES`, `best_key` |
| Nilgiri corrections | Adds back endemics BirdNET's location filter drops; reads BirdNET's Palani laughingthrush as the Nilgiri laughingthrush | [`ml/labels.py`](ml/labels.py), `ALWAYS_ALLOW`, `BIRDNET_PROXIES` |
| Species not expected here | A confident match to a species outside the site's list is shown as **ambiguous, not expected here**, never as known | [`ml/engine.py`](ml/engine.py), `analyze` |
| Is there a call at all? | Measures how far the loudest moment rises above the clip's own background, so static that BirdNET "recognises" is filtered as noise | [`ml/evidence.py`](ml/evidence.py), `contrast_db`, `is_tonal` |
| Fingerprints | BirdNET embedding of the call (audio); ImageNet ResNet-50 embedding of the detected animal (photos) | [`ml/evidence.py`](ml/evidence.py), [`ml/embed.py`](ml/embed.py) |
| Grouping unknowns | Average-linkage clustering on cosine distance. The number of groups is not fixed, and a file unlike the others stays on its own | [`ml/cluster.py`](ml/cluster.py) |
| Scoring | File-level precision / recall / F1, per species, confidence cut-off sweep, top-1 accuracy, confusion list | [`ml/evaluate.py`](ml/evaluate.py) |

**Why pretrained models instead of training from scratch:** no labelled Nilgiri data was available before evaluation. BirdNET and SpeciesNet are trained on millions of labelled examples and are already used by conservation organisations. Training from scratch in a hackathon would perform worse. The labelled evaluation data can later be used to fine-tune them (see [Roadmap](#11-roadmap)).

**Hardware:** runs locally on a laptop GPU (NVIDIA RTX 4050, CUDA via PyTorch). It needs no paid API.

## 4. Evaluation and results

Measured with [`ml/evaluate.py`](ml/evaluate.py) against the organisers' labelled dataset:

```
ml\.venv\Scripts\python ml\evaluate.py --pred ml\out\predictions.csv --truth answers.csv --json ml\out\report.json
```

| Metric | Score |
|---|---|
| Precision (micro) | _to be filled after evaluation_ |
| Precision (macro, per-species mean) | _to be filled_ |
| Recall | _to be filled_ |
| F1 | _to be filled_ |
| Top-1 accuracy | _to be filled_ |
| Confidence cut-off | _to be filled_ |

**Method:**
- Scoring is **per file**: a file's predicted labels are the species detected at or above the confidence cut-off. Precision = correct labels ÷ predicted labels; recall = correct labels ÷ true labels.
- A file in the answer key with no detections counts as a miss. A wrongly predicted species in an empty file counts as a false positive.
- The evaluator sweeps cut-offs from 0.10 to 0.95, so the precision/recall trade-off is visible and the choice of cut-off is justified, not tuned blindly.
- The full per-species breakdown and most common confusions are written to `ml/out/report.json`.

**Evaluator self-test:** checked on a hand-built answer key, including a multi-species file, an empty file, a blank image and mismatched path formats. All counts matched a hand calculation. It correctly reported the Nilgiri pipit → Paddyfield pipit confusion.

**Pre-evaluation check on public sample files** (not the organisers' data, and not Nilgiri species):
- **Camera traps:** the 9 test images that ship with SpeciesNet (6 species, 2 blanks, 1 person, 1 vehicle) scored 9/9 correct: precision 100%, recall 100% at cut-off 0.50, geofence off.
- **Audio:** BirdNET's example recording, with the location filter off, gave species-level detections at confidence 0.5 or higher, plus an engine-noise detection. With the Ooty filter on, its North American birds are correctly removed and the engine noise is kept.
- **Grouping cut-offs:** measured on the same few public files. Photos: altered copies of one photo 0.90-0.98 similar, different subjects at most 0.57, cut-off 0.70. Audio: same species 0.72-0.76, different species 0.52-0.73, cut-off 0.74. The audio figures come from only 7 clips and the gap is narrow, so audio grouping is provisional.
- **Automated tests:** 55 tests ([`ml/tests/`](ml/tests/)), covering corrupt, truncated and empty files, odd answer-key formats, the upload service, noise filtering, out-of-area species and clustering.

## 5. Product features (with code evidence)

| Feature | What it does | Where |
|---|---|---|
| **To review** | Filter predictions by status (known / ambiguous / unknown), source (audio / camera / both) and site | [`js/dashboard.js`](js/dashboard.js), `renderFilters`, `renderResults` |
| **Why this prediction** | Explains each prediction's confidence across audio, image and habitat evidence | `renderConf` |
| **Listen** | Uploads: the file's real spectrogram and sound, with BirdNET's detections boxed. Sample season: drawn spectrograms with example noise regions | `renderAudio` |
| **Camera traps** | Frames with detection boxes. In the sample season, each frame is paired with the audio event recorded at the same moment (matching of new pipeline output by time is on the [Roadmap](#11-roadmap)) | `renderCamera`; `match` field in [`js/data.js`](js/data.js) |
| **Your uploads** | Real results on every panel: spectrogram, playback, photo with boxes, evidence, review status and notes. Kept only in the visitor's browser (IndexedDB) | [`js/uploads.js`](js/uploads.js) |
| **Unknown clusters** | Uploads: groups and map positions computed from the files' fingerprints, with nearest known upload. Sample season: illustrative | [`ml/cluster.py`](ml/cluster.py), `renderScatter` |
| **Investigate next** | Ranked queue of what most needs a human decision | `renderQueue`; `queue_items` table |
| **Out-of-range flags** | Species detected outside known range; reviewers vote | `out_of_range` column, flag votes |
| **Observation record** | Full evidence page per observation, with reviewer notes and status history (model verdict vs. reviewed verdict) | [`observation.html`](observation.html); `observations.model_status` / `status` |
| **Accounts** | Email sign-up with confirmation, sign-in, password reset, optional Google / Microsoft institutional sign-in | [`js/backend.js`](js/backend.js), `signUp`, `oauth`, `resetPassword` |
| **Offline demo mode** | Runs on a built-in December 2026 sample season when no database is configured | [`js/data.js`](js/data.js) |

## 6. Data safety and access control

Access is enforced **in the database** with PostgreSQL row-level security: **28 policies** across all tables in [`supabase/schema.sql`](supabase/schema.sql). It doesn't rely on hiding buttons in the page.

| Role | Permissions |
|---|---|
| Not yet approved | Read only |
| Student | Read, with **exact locations of sensitive species hidden**; add notes |
| Field researcher / forest department | Mark noise and unknowns, vote on range flags, propose cluster names, upload |
| Taxonomist | All of the above, plus confirm cluster names |
| Coordinator | Everything, plus approve new people |

- Sensitive species are marked by `species.sensitive`, and the policy hides them from students (see `supabase/schema.sql`, around line 336).
- New and institutional sign-ins start unapproved until a coordinator approves them.
- Only the public anon key is in the front end. The `service_role` key is never shipped ([SETUP.md](SETUP.md)).
- The record keeps the model's original verdict alongside the human-reviewed verdict, so model errors stay auditable.

## 7. How this meets the judging criteria

| Criterion | Evidence |
|---|---|
| **Problem relevance** | Built for a specific real problem: endemic-species monitoring in the Nilgiris, with real sites (Avalanche, Mukurthi, Upper Bhavani, Doddabetta, Bangitappal) and real endemic species |
| **Technical depth** | A two-modality AI pipeline (audio + image), location and country filtering, label harmonisation, a reproducible evaluator, and a full-stack app with database-enforced security |
| **AI performance** | Measured, not claimed: precision / recall / F1, per species, with a cut-off sweep ([section 4](#4-evaluation-and-results)) |
| **Innovation** | Human-in-the-loop design: uncertainty routing, unknown clusters for possible new taxa, out-of-range voting, model-vs-human verdict tracking |
| **Responsible AI** | Sensitive-species protection, honest uncertainty, no forced labels on unknowns, stated limitations ([section 8](#8-limitations)) |
| **Completeness** | Working sign-in flow, dashboard, evidence pages, database schema, seed data, ML pipeline, evaluator, setup docs, live deployment |
| **Reproducibility** | Single-command prediction and scoring, pinned setup steps, seed SQL generated from one source (`scripts/build-seed.mjs`) |
| **Cost and accessibility** | Free, open-source models running on a laptop GPU; no paid API |

## 8. Limitations

- **Frogs:** BirdNET does not cover Western Ghats frogs such as the Nilgiri bush frog (*Raorchestes tinniens*), so the pipeline will not report them. In the dashboard, unidentified frog calls are shown as unknown clusters for human review (sample season).
- **Nilgiri endemics missing from BirdNET 2.4:** it has no class for the Nilgiri laughingthrush, Nilgiri pipit or Nilgiri wood pigeon.
  - Laughingthrush: BirdNET's Palani laughingthrush (*Montecincla fairbanki*) is read as the Nilgiri laughingthrush, because it is the only *Montecincla* in the Nilgiris ([`ml/labels.py`](ml/labels.py), `BIRDNET_PROXIES`).
  - Nilgiri pipit: likely to be reported as Paddyfield pipit.
  - Wood pigeon: no stand-in.
- **Location filter under-predicts endemics:** BirdNET's own species list for Ooty leaves out the Nilgiri flycatcher and the sholakilis, so the pipeline adds them back (`ALWAYS_ALLOW`).
- **Audio and photos are not combined yet:** each upload is judged on its own file plus the location. The combined scores in the sample season are illustrative.
- **One result per file:** a clip with several species shows all detections on the spectrogram but gets one status, from the best match.
- **Uploads need the analysis service,** which runs on a laptop during demos. Saved results stay viewable when it is offline.
- **Coarse camera labels:** SpeciesNet sometimes returns only a genus or family. These are kept at that level and never guessed down to a species.
- **File-level scoring:** the evaluator scores whole files, not time segments within a clip.
- **Prototype data:** without a connected database, the dashboard shows a sample season or the visitor's own uploads, not live field data.

## 9. How to run

### Dashboard
Static site with no build step:
```
python -m http.server 5173
```
Then open http://localhost:5173. In demo mode any email and password open the dashboard. To connect a database, follow [SETUP.md](SETUP.md).

### AI pipeline
Python 3.11 ([details](ml/README.md)):
```
py install 3.11
py -V:3.11 -m venv ml\.venv
ml\.venv\Scripts\python -m pip install torch==2.6.0 torchvision==0.21.0 --index-url https://download.pytorch.org/whl/cu124
ml\.venv\Scripts\python -m pip install -r ml\requirements.txt

ml\.venv\Scripts\python ml\predict.py  --audio <audio folder> --images <image folder> --out ml\out\predictions.csv
ml\.venv\Scripts\python ml\evaluate.py --pred ml\out\predictions.csv --truth <answers.csv> --json ml\out\report.json
ml\.venv\Scripts\python -m unittest discover -s ml\tests -v
```
These are the exact steps and versions used to build `ml\.venv` ([`ml/requirements.txt`](ml/requirements.txt)). The first run downloads the SpeciesNet and MegaDetector weights (about 500 MB). Without an NVIDIA GPU, install the CPU build of PyTorch instead; it's slower but gives the same results.
Options for the evaluator: `--truth-folders` (labels from folder names), `--aliases` (map unusual label names), `--species-only` (ignore blank / human / vehicle), `--cut` (fixed cut-off).

## 10. Project structure

```
index.html, login.html, signup.html, reset.html   sign-in flow
dashboard.html, observation.html                  review dashboard and evidence pages
js/backend.js      Supabase auth and data access
js/dashboard.js    dashboard panels
js/uploads.js      the visitor's uploads as dashboard data
js/data.js         sample season (sites, species, recordings, frames, observations)
css/canopy.css     styles
supabase/          schema with row-level security, seed data, one-shot setup
scripts/           build-seed.mjs: generates seed SQL from js/data.js
ml/predict.py      runs BirdNET and SpeciesNet over a folder
ml/engine.py       analyses one uploaded file
ml/evidence.py     spectrogram, call band, noise check, fingerprints
ml/cluster.py      groups similar unknowns
server/app.py      upload and clustering service (FastAPI)
ml/evaluate.py     precision / recall / F1 against an answer key
ml/labels.py       species name harmonisation and Nilgiri corrections
ml/tests/          55 automated tests
ml/requirements.txt  pinned versions
```

## 11. Roadmap

1. **Fine-tune** BirdNET and SpeciesNet on labelled Nilgiri data, starting with the species the evaluation shows are weakest.
2. **Add a frog call classifier** for Western Ghats amphibians.
3. **Learn from reviewers:** feed every human correction back as training data, so accuracy improves each season.
4. **Share uploads between reviewers** by storing results in the database instead of one browser.
5. **Match audio and camera detections by time and site,** so a call and a photo of the same animal support each other's confidence.

## Tech stack
HTML / CSS / JavaScript · Supabase (PostgreSQL, Auth, Storage, row-level security) · Vercel · Python 3.11 · PyTorch (CUDA) · BirdNET · MegaDetector + SpeciesNet
