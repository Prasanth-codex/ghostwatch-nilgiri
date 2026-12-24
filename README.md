# GhostWatch AI: reliable biodiversity intelligence for Tamil Nadu's forests

> **Summary for reviewers**
> GhostWatch AI combines wildlife recordings, camera-trap photos and ecological information in one platform. It identifies known and unfamiliar species, separates real declines from missed detections, and recommends where a field team should go first with the resources it has. (Earlier versions, the site address and some file names use the project's first name, Canopy.)
> Pretrained wildlife models (BirdNET, MegaDetector + SpeciesNet) make the first pass. The dashboard routes uncertain, out-of-range and unknown detections to the right human expert, enforces role-based data safety in the database, and keeps every decision with its evidence. Upload a recording or photo and it is analysed by the real models, appears on the dashboard with its own spectrogram or photo, and is grouped with similar unknowns. Until then the dashboard shows a clearly labelled sample season of invented data; the two are never mixed.
> Every claim below points to the file that implements it.

**Live demo:** https://ghostwatch-nilgiri.vercel.app. Choose **Explore as a guest** to look around without an account.

---

## Contents
1. [Problem](#1-problem)
2. [Solution at a glance](#2-solution-at-a-glance)
3. [AI pipeline](#3-ai-pipeline)
4. [Evaluation and results](#4-evaluation-and-results)
   - [Bonus mission: The Ghost Population](#bonus-mission-the-ghost-population)
5. [Product features (with code evidence)](#5-product-features-with-code-evidence)
6. [Data safety and access control](#6-data-safety-and-access-control)
7. [How this meets the judging criteria](#7-how-this-meets-the-judging-criteria)
8. [Limitations](#8-limitations)
9. [How to run](#9-how-to-run)
10. [Project structure](#10-project-structure)
11. [Roadmap](#11-roadmap)

---

## 1. Problem

Tamil Nadu runs several wildlife monitoring and conservation programmes, but fewer recorded sightings do not always mean fewer animals. Coverage is incomplete, equipment fails, weather and noise interfere, and sound, photo and habitat records sit apart. Unidentified observations pile up, and field teams are sent out without knowing which visit matters most.

| Problem | What GhostWatch AI does | Where |
|---|---|---|
| Fewer sightings may not be a real decline | Separates real losses from species that only went undetected, with a probability for each | Dashboard, **Ghost Population** page |
| Equipment failures and gaps in coverage | Lists sites whose recorders or cameras fell silent, and never counts silence from a dead device as absence | **Equipment to check** |
| Sound, photos and ecology kept apart | A recording and a photo of the same species, at the same site within a day, support each other. Location records and habitat are part of the evidence | [`js/fuse.js`](js/fuse.js), observation page |
| Unidentified observations | Flagged as possible unknowns, grouped by similarity and queued for an expert | **Unknown Clusters**, **Investigation Queue** |
| Limited field resources | Picks the best set of sites for any budget. At 30 units it covers 44% of the remaining doubt for 17% of the cost of visiting every site | **Where to send the field team** |

The change analysis runs on the organisers' simulated 120-site survey, because no real multi-year Tamil Nadu survey was available. Uploaded files are analysed separately and don't feed into it yet.

The first region covered is the Nilgiri Biosphere Reserve. Fully automatic classifiers fail there in four specific ways:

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
          scored against labelled data (ml/evaluate.py)        GhostWatch AI      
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
| Name harmonisation | Scientific names, common names, old synonyms (e.g. *Trochalopteron* → *Montecincla*) and dashboard IDs all map to one key | [`ml/labels.py`](ml/labels.py), `CANOPY_SPECIES`, `best_key` |
| Nilgiri corrections | Adds back endemics BirdNET's location filter drops; reads BirdNET's Palani laughingthrush as the Nilgiri laughingthrush | [`ml/labels.py`](ml/labels.py), `ALWAYS_ALLOW`, `BIRDNET_PROXIES` |
| Species not expected here | A confident match to a species outside the site's list is shown as **ambiguous, not expected here**, never as known. If the photo model, asked without its country filter, is sure of a foreign animal, the local name is not accepted either | [`ml/engine.py`](ml/engine.py), `analyze` |
| Is there a call at all? | Measures how far the loudest moment rises above the clip's own background, so static that BirdNET "recognises" is filtered as noise | [`ml/evidence.py`](ml/evidence.py), `contrast_db`, `is_tonal` |
| Self-supervised photo fingerprints | DINOv2 ViT-S/14, learned from unlabelled images, describes each detected animal. It drives grouping and the local species library | [`ml/ssl_embed.py`](ml/ssl_embed.py) |
| Sound fingerprints | BirdNET embedding, with what all recordings share removed (learned from recordings without using their labels). Self-supervised BirdAVES was tested and told species apart less well, so it is not used | [`ml/evidence.py`](ml/evidence.py), [`ml/local_id.py`](ml/local_id.py), `Space` |
| Is a named sound really that species? | A confident name goes to a person when another species is clearly heard in the same clip, or when the sound is unlike every confirmed local recording | [`ml/local_id.py`](ml/local_id.py), `sound_doubt`, `Heard` |
| Local species library | 18 Nilgiri species learned from about 12 example photos each, including the Nilgiri tahr and Nilgiri langur. Weighed against SpeciesNet's answer; similar relatives need both to agree | [`ml/local_id.py`](ml/local_id.py), [`ml/engine.py`](ml/engine.py), `name_photo` |
| Measured confidence | Scores are turned into "how often is an answer like this right?", fitted on labelled files. Weak BirdNET scores are left as they are | [`ml/calibrate.py`](ml/calibrate.py) |
| Overlapping calls, several animals | Other species in the same 3 seconds are listed and drawn; animals in a photo are counted | [`ml/engine.py`](ml/engine.py), `others` |
| Poor files | Blurred, very dark, cut-off or tiny animals and weak recordings are flagged, and count for less when sources disagree | [`ml/evidence.py`](ml/evidence.py), `image_quality`, `audio_quality` |
| Sound and photo together | Agreement raises confidence, but two unsure sources still go to a person. In a conflict the clearly stronger source decides at lower confidence, otherwise no name is accepted and a person is asked. A missing source is stated | [`js/fuse.js`](js/fuse.js) |
| Grouping unknowns | Average-linkage clustering on cosine distance. The number of groups is not fixed, and a file unlike the others stays on its own | [`ml/cluster.py`](ml/cluster.py) |
| Scoring | File-level precision / recall / F1, per species, confidence cut-off sweep, top-1 accuracy, confusion list | [`ml/evaluate.py`](ml/evaluate.py) |

**Why pretrained models instead of training from scratch:** little labelled Nilgiri data exists. BirdNET and SpeciesNet are trained on millions of labelled examples and are already used by conservation organisations. Training from scratch in a hackathon would perform worse, so only a small local layer is trained on top.

**Hardware:** developed on a laptop GPU (NVIDIA RTX 4050, CUDA via PyTorch). Live uploads run on ordinary cloud processors ([`server/modal_app.py`](server/modal_app.py)); 33 test files got the same answers on both. It needs no paid API.

## 4. Evaluation and results

Two parts of the platform make predictions, and they have been tested to different depths:

| Part | Tested on | Result |
|---|---|---|
| **Change analysis** (is a species really gone?) | The organisers' 60 labelled sites, whole sites held out | Presence accuracy **90.4%**, against 74.3% for raw detections ([details](#bonus-mission-the-ghost-population)) |
| **Photo identification** | 227 iNaturalist photos, 18 Nilgiri species, 150 photographers | Right species **83%**, against 33% for SpeciesNet alone |
| **Sound identification** | 209 iNaturalist recordings, 23 species, 58 recordists | Right species **73%** (BirdNET) |

### Species identification, measured

All test files come from South India, have names agreed by the iNaturalist community, and were uploaded after the models were released (sound after July 2023, photos after July 2025). Each file is scored by a version that saw no other file from the same person.

| Check | Photos, SpeciesNet alone | Photos, GhostWatch AI | Sounds, BirdNET alone | Sounds, GhostWatch AI |
|---|---|---|---|---|
| Best guess is the right species | 33% | **83%** | 73% | 73% |
| Marked known, and right | 75 of 87 | **126 of 127** | 98 of 112 | **80 of 83** |
| Unfamiliar frogs and lizards wrongly marked known | 3 of 35 | **0 of 35** | 0 of 12 | 0 of 12 |
| True species hidden from the model, another name marked known | – | **4 of 227** | 17 of 209 | **10 of 209** |
| Grouped files that belong with their group | 100% | 92% | 94% | 89% |
| Files that found a group | 45% | **94%** | 30% | **72%** |

- Photos are scored through the same code that answers uploads. The local library alone puts the right species first 92% of the time; in the full pipeline some of those answers are held back as "animal" or a family name, because the evidence is too weak. Only 8 of 227 photos got a wrong species name.
- A sound is marked known only if no other species is clearly heard in the clip and it resembles a confirmed local recording. This raised correct "known" sounds from 88% to 96%, and sends 18 correct ones to a person. The test recordings all come from the 23 species in that collection, so species outside it will go to a person more often.
- The photo gain is large because SpeciesNet has no class for several local species or stops at the family. For sound, naming accuracy is BirdNET's own; the gain is in grouping. Grouping finds far more matches at slightly lower purity.
- Confidence: photo answers given about 97% were right 97% of the time, sounds given about 90% were right 85% of the time. The full table is on the **Explore** page.
- These are clear files chosen by people. Real camera traps and recorders will do worse. The test holds few unfamiliar sounds (12, all frogs).
- Re-create it with `ml/fetch_testset.py`, `ml/benchmark.py` and `ml/calibrate.py`. The files themselves are not in this repository.

### Scorer for a labelled set

The scorer for species identification is ready. With a labelled set it reports precision, recall, F1 and top-1 accuracy:

```
ml\.venv\Scripts\python ml\evaluate.py --pred ml\out\predictions.csv --truth answers.csv --json ml\out\report.json
```

**Method:**
- Scoring is **per file**: a file's predicted labels are the species detected at or above the confidence cut-off. Precision = correct labels ÷ predicted labels; recall = correct labels ÷ true labels.
- A file in the answer key with no detections counts as a miss. A wrongly predicted species in an empty file counts as a false positive.
- The evaluator sweeps cut-offs from 0.10 to 0.95, so the precision/recall trade-off is visible and the choice of cut-off is justified, not tuned blindly.
- The full per-species breakdown and most common confusions are written to `ml/out/report.json`.

**Evaluator self-test:** checked on a hand-built answer key, including a multi-species file, an empty file, a blank image and mismatched path formats. All counts matched a hand calculation. It correctly reported the Nilgiri pipit → Paddyfield pipit confusion.

**Pre-evaluation check on public sample files** (not the organisers' data, and not Nilgiri species):
- **Camera traps:** the 9 test images that ship with SpeciesNet (6 species, 2 blanks, 1 person, 1 vehicle) scored 9/9 correct: precision 100%, recall 100% at cut-off 0.50, geofence off.
- **Audio:** BirdNET's example recording, with the location filter off, gave species-level detections at confidence 0.5 or higher, plus an engine-noise detection. With the Ooty filter on, its North American birds are correctly removed and the engine noise is kept.
- **Grouping cut-offs:** chosen on half of the test species and checked on the other half, 12 times over ([`ml/calibrate.py`](ml/calibrate.py)).
- **Automated tests:** 71 tests ([`ml/tests/`](ml/tests/)) for the upload pipeline and 17 ([`ghost/tests/`](ghost/tests/)) for the bonus mission and 17 ([`js/tests/`](js/tests/)) for combined evidence, the planner and field advice, covering corrupt, truncated and empty files, odd answer-key formats, the upload service, noise filtering, out-of-area species and clustering.

## Bonus mission: The Ghost Population

*"Discover what is truly disappearing, not merely what is no longer being detected."*
Open **Ghost Population** in the menu ([`ghost.html`](ghost.html)). The analysis is in [`ghost/`](ghost/) and the result tables are in [`ghost/out/`](ghost/out/). It uses the organisers' simulated detector data for 120 sites, 10 species and 4 survey periods (W0 to W3).

**What was going wrong.** Between W0 and W3, recorded time per survey fell from 72% to 50% of the schedule, and silent devices rose from 4% to 12%. New firmware (F2), used in 56% of surveys from W2, finds more (29% against 17% of present species per survey) but also raises more false alarms (9% against 4%). Raw detections therefore report losses that never happened and hide some that did.

| Mission objective | What was done | Where |
|---|---|---|
| Fix data inconsistencies | Mixed spellings, repeated rows, percentages, impossible values and gaps repaired, each one counted. Output from devices that recorded nothing is not treated as absence | [`clean.py`](ghost/clean.py), [`data_repairs.csv`](ghost/out/data_repairs.csv) |
| Probability of presence in every period | Dynamic occupancy model: habitat-driven persistence and arrival, plus detector evidence weighed by firmware, recorded time, noise, obstruction, rain, time of day and how well the species suits the device | [`model.py`](ghost/model.py), [`presence_probability.csv`](ghost/out/presence_probability.csv) |
| Genuine losses and misleading trends | Raw change compared with modelled change, for each site and species and each region | [`site_species_verdicts_blind.csv`](ghost/out/site_species_verdicts_blind.csv), [`regional_trends_blind.csv`](ghost/out/regional_trends_blind.csv) |
| Uncertainty and priority regions | 80 refits on resampled sites give 90% ranges. Regions are ranked by weighted loss and remaining uncertainty | [`region_priority.csv`](ghost/out/region_priority.csv) |
| Field sites within 30 units, at least 2 per region | Exact optimisation of the expected information about losses, weighted by conservation weight | [`analyse.py`](ghost/analyse.py), [`field_plan.csv`](ghost/out/field_plan.csv) |

**Accuracy on known (CAL) sites**, 10-fold cross-validation with whole sites held out:

| Check | Raw detections | Detected twice | GhostWatch AI |
|---|---|---|---|
| Presence calls correct | 74.3% | 82.3% | **90.4%** |
| Presence calls correct in W3 | 65.8% | – | **87.3%** |
| Reported losses that were real | 47 of 120 (39%) | 71 of 139 (51%) | **65 of 86 (76%)** |
| Losses rated 80% or more likely that were real | – | – | **41 of 46 (89%)** |
| Real losses found (of 101) | 47% | **70%** | 64% |
| Reported arrivals that were real | 38 of 120 (32%) | – | **38 of 58 (66%)** |
| Average error in regional change | 14.5 points | – | **7.9 points** |

"Detected twice" is a stricter simple rule: a species counts as present only after two detections. It finds slightly more real losses than the model (71 against 65), but nearly half of the losses it reports are false.

Presence AUC is 0.970 and the Brier score is 0.069.

**Findings on the 60 BLIND sites.** 60 local losses rated 80% or more likely and 50 more rated 50 to 80%, out of 600 site and species pairs. 21 species-at-site records went quiet but are most likely still there, and 35 "disappearances" were probably never there. SP03 declines in all three regions, SP01 in Central and North, SP07 in Central and SP05 in North. SP05 also declines in Central although raw detections show a small rise. North and Central come out as the priority regions, almost level. The field plan visits 17 sites for exactly 30 units (5 Central, 7 North, 5 South).

**Limits.**
- About a third of real losses are still missed.
- About a third of reported arrivals are not real (20 of 58), so check an arrival before reporting it.
- The 90% ranges held the true regional change 25 times out of 30, so they are slightly narrow.
- Model settings were chosen on the same CAL sites, so results on new sites may be a little lower.
- The files do not label CAL and BLIND. The 60 sites in `reference_occupancy.csv` were taken as CAL and the other 60 as BLIND; BLIND sites never contribute a label.

**Run it offline** (one to three minutes, no internet, no GPU):
```
ml\.venv\Scripts\python ghost\analyse.py
ml\.venv\Scripts\python -m unittest discover -s ghost\tests
node --test js/tests/logic.test.js js/tests/advice.test.js
```
Only pandas, NumPy and scikit-learn are needed ([`ghost/requirements.txt`](ghost/requirements.txt)). The organisers' six CSV files are not in this repository: put them in `ghost\data`, or point to them with `--data <folder>`.

## 5. Product features (with code evidence)

| Feature | What it does | Where |
|---|---|---|
| **To review** | Filter predictions by status (known / ambiguous / unknown), source (audio / camera / both) and site | [`js/dashboard.js`](js/dashboard.js), `renderFilters`, `renderResults` |
| **Why this prediction** | Explains each prediction's confidence across audio, image and habitat evidence | `renderConf` |
| **What to do next** | Short field advice for each result, in English or Tamil. Tamil translated with Adaption, then corrected; not yet checked by a fluent reader | [`js/advice.js`](js/advice.js), [`adaption/`](adaption/) |
| **Listen** | Uploads: the file's real spectrogram and sound, with BirdNET's detections boxed. Sample season: drawn spectrograms with example noise regions | `renderAudio` |
| **Camera traps** | Frames with detection boxes. In the sample season, each frame is paired with the audio event recorded at the same moment  | `renderCamera`; `match` field in [`js/data.js`](js/data.js) |
| **Your uploads** | Real results on every panel: spectrogram, playback, photo with boxes, evidence, review status and notes. Kept only in the visitor's browser (IndexedDB) | [`js/uploads.js`](js/uploads.js) |
| **Combined evidence** | An uploaded recording and photo of the same species, same site and within a day become one stronger result. Two that disagree within 30 minutes go to the review queue. Without file times the match is shown but confidence is not raised | [`js/fuse.js`](js/fuse.js) |
| **How accurate is it** | The measured results of section 4, on the page itself | `renderAccuracy` in [`js/dashboard.js`](js/dashboard.js) |
| **Species and habitat** | How each species' true presence goes with canopy and disturbance at the 60 known sites | `habitat_links` in [`ghost/analyse.py`](ghost/analyse.py) |
| **Budget planner** | Best field sites for any budget, exact, with at least two in each region | [`js/planner.js`](js/planner.js) |
| **Unknown clusters** | Uploads: groups and map positions computed from the files' fingerprints, with nearest known upload. Sample season: illustrative | [`ml/cluster.py`](ml/cluster.py), `renderScatter` |
| **Investigate next** | Ranked queue of what most needs a human decision | `renderQueue`; `queue_items` table |
| **Not expected here** | A confident match to a species outside the site's expected list is held for review instead of being accepted | [`ml/engine.py`](ml/engine.py), `analyze`; `out_of_range` column |
| **Export** | The review queue as a CSV file or a printable report (print, or save as PDF) | `printReport` in [`js/dashboard.js`](js/dashboard.js) |
| **Observation record** | Full evidence page per observation, with reviewer notes and status history (model verdict vs. reviewed verdict) | [`observation.html`](observation.html); `observations.model_status` / `status` |
| **Accounts** | Email sign-up, sign-in, password reset, optional Google / Microsoft institutional sign-in | [`js/backend.js`](js/backend.js), `signUp`, `oauth`, `resetPassword` |
| **Guest mode** | Opens a built-in December 2026 sample season, with nothing written to the database. Every count on screen is worked out from the records shown | [`js/data.js`](js/data.js) |

## 6. Data safety and access control

Access is enforced **in the database** with PostgreSQL row-level security: **28 policies** across all tables in [`supabase/schema.sql`](supabase/schema.sql). It doesn't rely on hiding buttons in the page.

| Role | Permissions |
|---|---|
| Guest (no account) | Browse the built-in sample season, upload and analyse files; changes to shared records aren't saved |
| Student | Read, with **exact locations of sensitive species hidden**; add notes |
| Field researcher / forest department | Mark noise and unknowns, propose cluster names, upload |
| Taxonomist | All of the above, plus confirm cluster names |
| Coordinator (set in SQL) | Same as taxonomist, for whoever runs the station |

- Sensitive species are marked by `species.sensitive`. The database hides those observations from student accounts, together with their photos, recordings, notes, votes, history, queue entries and stored files. A database set up before 24 December 2026 needs [`supabase/fix-sensitive-access.sql`](supabase/fix-sensitive-access.sql) run once. People choose their own role at sign-up, so a real deployment should verify roles before holding real locations. This season is invented sample data.
- New accounts work straight away, so the platform can be tried without waiting for anyone. Nobody can change their own role afterwards, and each person can edit only the specific columns their role needs.
- Only the public (publishable) key is in the front end. The `service_role` key is never shipped ([SETUP.md](SETUP.md)).
- The record keeps the model's original verdict alongside the human-reviewed verdict, so model errors stay auditable.

## 7. How this meets the judging criteria

| Criterion | Evidence |
|---|---|
| **Multimodal fusion, and coping when a source is missing** | Sound, photo and location are weighed together; conflicts are resolved or sent to a person; a missing source is stated and the file keeps its own result ([`js/fuse.js`](js/fuse.js), 12 tests) |
| **Open-set novelty and unsupervised pattern discovery** | Self-supervised fingerprints and clustering with no fixed number of groups. 0 of 35 unfamiliar photos (frogs, lizards) and 0 of 12 unfamiliar sounds (all frogs) were accepted as known ([section 4](#4-evaluation-and-results)) |
| **Ecological plausibility and explainable evidence** | Site and season location model for birds, a Nilgiri list for mammals, GBIF records nearby, habitat links, and a plain-language reason with every result |
| **Dashboard clarity and live execution** | Live site with spectrograms, photos with boxes, cluster map, ranked queue and measured accuracy. Uploads run the real models |
| **Known, unfamiliar and noise kept apart** | Four statuses; weak matches are never forced into a species; static, empty frames, people and vehicles are filtered |
| **Second phase** | The Ghost Population mission: 90.4% presence accuracy on held-out sites, against 74.3% for raw detections |

## 8. Limitations

- **Species identification is tested on public files, not field data:** iNaturalist photos and recordings are clearer than camera traps and field recorders. The local photo library covers 18 species.
- **Unfamiliar birds can still be misnamed:** a bird that sounds like a local one can pass both sound checks. With each bird's true species hidden, another name was accepted for 10 of 209 recordings (17 before the checks). No recordings of truly unfamiliar birds have been tested.
- **Frogs:** BirdNET does not cover Western Ghats frogs such as the Nilgiri bush frog (*Raorchestes tinniens*), so the pipeline will not report them. In the dashboard, unidentified frog calls are shown as unknown clusters for human review (sample season).
- **Nilgiri endemics missing from BirdNET 2.4:** it has no class for the Nilgiri laughingthrush, Nilgiri pipit or Nilgiri wood pigeon.
  - Laughingthrush: BirdNET's Palani laughingthrush (*Montecincla fairbanki*) is read as the Nilgiri laughingthrush, because it is the only *Montecincla* in the Nilgiris ([`ml/labels.py`](ml/labels.py), `BIRDNET_PROXIES`).
  - Nilgiri pipit: BirdNET is likely to call it a Paddyfield pipit. The library has no recording of either, so the call should be sent to a person as unlike any confirmed recording; this has not been tested on real pipit calls.
  - Wood pigeon: no stand-in.
- **Location filter under-predicts endemics:** BirdNET's own species list for Ooty leaves out the Nilgiri flycatcher and the sholakilis, so the pipeline adds them back (`ALWAYS_ALLOW`).
- **Grouping is weaker for truly new animals:** the 92% purity was measured on the 18 familiar species. In a separate small check on 33 unfamiliar files, only 10 were grouped by the right species (23 by the right genus). Treat a group as a reason to look, not as one new species.
- **Dates and clocks:** a recording's date comes from the photo data or the file name. A clock set to the future is ignored, but a wrong time zone or a slow clock cannot be noticed.
- **Combining sound and photo is a simple rule:** it assumes the two sources make mistakes independently, and neither agreement nor the conflict rule has been measured on real paired field data. The combined scores in the sample season are illustrative.
- **Uploads and the change analysis are separate:** a few uploads cannot show a population trend, so uploads do not change the Ghost Population results.
- **One status per file:** other species in a clip are listed and drawn, but the status comes from the best match.
- **Uploads need the analysis service,** which runs on Modal's free monthly credit. It sleeps after 10 quiet minutes, so the first upload after that can take up to about a minute. Saved results stay viewable when it is offline.
- **Coarse camera labels:** SpeciesNet sometimes returns only a genus or family. These are kept at that level and never guessed down to a species.
- **File-level scoring:** the evaluator scores whole files, not time segments within a clip.
- **Prototype data:** without a connected database, the dashboard shows a sample season or the visitor's own uploads, not live field data.

## 9. How to run

### Dashboard
Static site with no build step:
```
python -m http.server 5173
```
Then open http://localhost:5173 and choose **Explore as a guest**. To use your own database, follow [SETUP.md](SETUP.md).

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
js/fuse.js         combines a recording and a photo, or flags that they disagree
js/accuracy-data.js  measured results, written by ml/calibrate.py
js/planner.js      best field sites for a budget
js/advice.js       picks the field advice for a result; texts in js/advice-data.js
adaption/          how the Tamil advice was made with Adaption
js/tests/          17 automated tests
js/uploads.js      the visitor's uploads as dashboard data
js/data.js         sample season (sites, species, recordings, frames, observations)
css/canopy.css     styles
supabase/          schema with row-level security, and a one-shot setup file (schema + sample season)
scripts/           build-seed.mjs (setup SQL from js/data.js), go_live.py (backup: analysis service from a laptop + deploy)
server/modal_app.py   runs the analysis service on Modal
ml/predict.py      runs BirdNET and SpeciesNet over a folder
ml/engine.py       analyses one uploaded file
ml/evidence.py     spectrogram, call band, noise check, fingerprints
ml/cluster.py      groups similar unknowns
server/app.py      upload and clustering service (FastAPI)
ml/evaluate.py     precision / recall / F1 against an answer key
ml/labels.py       species name harmonisation and Nilgiri corrections
ml/ssl_embed.py    self-supervised photo fingerprints (DINOv2)
ml/local_id.py     local species library, sound space, measured confidence
ml/fetch_testset.py, ml/benchmark.py, ml/calibrate.py   labelled test files, scoring, fitting
ml/tests/          71 automated tests
ghost.html, js/ghost.js, css/ghost.css   Ghost Population page
ghost/             bonus mission: cleaning, model, decisions, 17 tests
ghost/out/         bonus mission result tables
ml/requirements.txt  pinned versions
```

## 11. Roadmap

1. **Fine-tune** BirdNET and SpeciesNet on labelled Nilgiri data, starting with the species the evaluation shows are weakest.
2. **Add a frog call classifier** for Western Ghats amphibians.
3. **Learn from reviewers:** feed every human correction back as training data, so accuracy improves each season.
4. **Share uploads between reviewers** by storing results in the database instead of one browser.
5. **Run the change analysis on real Tamil Nadu surveys,** fed by the recordings and photos the platform identifies.

## Tech stack
HTML / CSS / JavaScript · Supabase (PostgreSQL, Auth, Storage, row-level security) · Vercel · Python 3.11 · PyTorch (CUDA) · BirdNET · MegaDetector + SpeciesNet · DINOv2 · Adaption (Tamil field advice)
