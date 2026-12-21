---
title: Canopy Analysis
emoji: 🌿
colorFrom: green
colorTo: gray
sdk: docker
app_port: 7860
pinned: false
short_description: Identify Nilgiri wildlife from audio clips and camera traps
---

# Canopy analysis service

Back end for the Canopy biodiversity dashboard (https://canopy-nilgiri.vercel.app).

- `POST /analyze` with a recording or camera-trap image (multipart `file`, plus `lat`, `lon`, optional `date`)
- `GET /lookup?name=<scientific name>&lat=&lon=`: GBIF records and a Wikipedia summary
- `GET /health`: whether the models have loaded

Audio is identified with BirdNET (restricted to species expected at the site), images with
MegaDetector + SpeciesNet (geofenced to India). When there is no confident local match a wider
search runs. A classifier trained on labelled Nilgiri data is used when `ml/models/head_*.joblib`
is present, and it steps aside for anything unlike its training data.

Uploaded files are analysed in memory and deleted straight away; they are not stored.
