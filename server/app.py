"""Canopy analysis service: upload one recording or camera-trap image, get a species back.

Run locally:   ml\\.venv\\Scripts\\python -m uvicorn server.app:app --port 7860
In the cloud:  server/modal_app.py runs this same file on Modal.

    GET  /health   -> {"ok": true, "ready": bool, ...}
    POST /analyze  multipart: file, lat, lon, date (YYYY-MM-DD, optional), external (true/false)
    POST /cluster  JSON: fingerprints from earlier /analyze answers -> groups and map positions

Nothing is kept on the server: the browser holds its own results and sends the fingerprints back.

Environment:
    ALLOWED_ORIGINS  comma-separated sites allowed to call this from a browser
                     (default: the Vercel site and localhost)
    CLIENT_IP_HEADER header holding the visitor's address (default: Cloudflare's; empty: use the connection's)
    CANOPY_AUDIO / CANOPY_IMAGES  set to 0 to switch a model off (saves memory)
"""
import hashlib
import os
import sys
import tempfile
import threading
import time
import traceback
from collections import defaultdict, deque
from datetime import datetime, timedelta
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'ml'))
from engine import OOTY, Engine, kind_of, parse_date  # noqa: E402
from evidence import taken_at  # noqa: E402

VERSION = '0.4.0'
MAX_MB = {'audio': 200, 'image': 50}
ORIGINS = [o.strip() for o in os.environ.get(
    'ALLOWED_ORIGINS',
    'https://ghostwatch-nilgiri.vercel.app,https://canopy-nilgiri.vercel.app,http://localhost:5173,http://localhost:5174,http://127.0.0.1:5173',
).split(',') if o.strip()]

engine = Engine(audio=os.environ.get('CANOPY_AUDIO', '1') != '0',
                images=os.environ.get('CANOPY_IMAGES', '1') != '0')
model_lock = threading.Lock()  # the models are not thread-safe: one analysis at a time
state = {'ready': False, 'error': None}

# One laptop serves everyone: no visitor may send files faster than this, and a full queue says so instead of hanging.
PER_MINUTE, MAX_WAITING = 40, 12
IP_HEADER = os.environ.get('CLIENT_IP_HEADER', 'cf-connecting-ip')
recent, waiting = defaultdict(deque), [0]
count_lock = threading.Lock()

app = FastAPI(title='GhostWatch analysis', version=VERSION)


@app.middleware('http')
async def limits(request: Request, call_next):
    if request.method == 'POST':
        # refused before the body is read
        size = request.headers.get('content-length', '')
        if size.isdigit() and int(size) > (max(MAX_MB.values()) + 5) * 1024 * 1024:
            return JSONResponse({'detail': f'the upload is larger than {max(MAX_MB.values())} MB'}, 413)
    if request.method == 'POST' and request.url.path == '/analyze':
        # the tunnel adds the visitor's address; it cannot be faked through the public link
        who, now = (IP_HEADER and request.headers.get(IP_HEADER)) or (request.client.host if request.client else ''), time.monotonic()
        with count_lock:
            for k in [k for k, v in recent.items() if not v or now - v[-1] > 60]:
                del recent[k]
            seen = recent[who]
            while seen and now - seen[0] > 60:
                seen.popleft()
            if len(seen) >= PER_MINUTE:
                return JSONResponse({'detail': 'too many files in one minute; wait a moment and try again'}, 429)
            if waiting[0] >= MAX_WAITING:
                return JSONResponse({'detail': 'the service is busy with other files; try again in a minute'}, 503)
            seen.append(now)
            waiting[0] += 1
        try:
            return await call_next(request)
        finally:
            with count_lock:
                waiting[0] -= 1
    return await call_next(request)


@app.exception_handler(RequestValidationError)
async def bad_request(request: Request, e: RequestValidationError):
    # the default reply repeats the input, which fails when that input is NaN
    where = '; '.join(f"{'.'.join(str(x) for x in d['loc'] if x != 'body') or 'request'}: {d['msg']}" for d in e.errors()[:3])
    return JSONResponse({'detail': where}, 422)


app.add_middleware(CORSMiddleware, allow_origins=ORIGINS, allow_origin_regex=r'https://(?:ghostwatch|canopy)-nilgiri(-[\w-]+)?\.vercel\.app',
                   allow_methods=['GET', 'POST'], allow_headers=['*'])


def practise():
    """Analyse three seconds of noise: the first recording is slow (code is compiled on first use), so no visitor gets it."""
    if not engine.want_audio:
        return
    import numpy as np
    import soundfile
    try:
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            path = Path(tmp) / 'practice.wav'
            soundfile.write(path, np.random.default_rng(0).normal(scale=.05, size=3 * 44100), 44100)
            engine.analyze(path, *OOTY, None, external=False, evidence=True)
    except Exception:       # only a rehearsal: the service works without it
        traceback.print_exc()


def _warm():
    try:
        with model_lock:
            engine.warm_up()
            practise()
        state['ready'] = True
    except Exception as e:  # keep serving /health so the problem is visible
        state['error'] = f'{type(e).__name__}: {e}'
        traceback.print_exc()


@app.on_event('startup')
def startup():
    threading.Thread(target=_warm, daemon=True).start()


@app.get('/')
def index():
    return {'service': 'GhostWatch analysis', 'version': VERSION,
            'endpoints': {'GET /health': 'readiness', 'POST /analyze': 'multipart: file, lat, lon, date, external',
                          'POST /cluster': 'JSON: {items: [{id, kind, embedding, unfamiliar, label}]}'}}


@app.get('/health')
def health():
    return {'ok': True, 'ready': state['ready'], 'error': state['error'], 'version': VERSION,
            'audio': engine.want_audio, 'images': engine.want_images,
            'trained_heads': sorted(engine.heads), 'local_model': bool(engine.local)}


@app.post('/analyze')
def analyze(file: UploadFile = File(...), lat: float = Form(OOTY[0]), lon: float = Form(OOTY[1]),
            date: str = Form(''), external: bool = Form(True)):
    name = file.filename or 'upload'
    kind = kind_of(name)
    if kind is None:
        raise HTTPException(400, f'{name}: unsupported file type. Use WAV, FLAC, MP3 or OGG audio, '
                                 'or JPEG, PNG or WebP images.')
    if not (-90 <= lat <= 90 and -180 <= lon <= 180):
        raise HTTPException(400, 'lat/lon are out of range')
    try:
        when = parse_date(date.strip()) if date and date.strip() else None
    except ValueError:
        raise HTTPException(400, 'date must look like 2026-12-19')
    if when and when > datetime.now() + timedelta(days=1):
        raise HTTPException(400, 'the date is in the future')

    limit = MAX_MB[kind] * 1024 * 1024
    suffix = Path(name).suffix.lower()
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        path = Path(tmp) / f'upload{suffix}'
        size, sha = 0, hashlib.sha256()
        with open(path, 'wb') as out:
            while chunk := file.file.read(1024 * 1024):
                size += len(chunk)
                if size > limit:
                    raise HTTPException(413, f'{name} is larger than {MAX_MB[kind]} MB')
                sha.update(chunk)
                out.write(chunk)
        if size == 0:
            raise HTTPException(400, f'{name} is empty')
        if not state['ready'] and state['error']:
            raise HTTPException(503, f'models failed to load: {state["error"]}')
        recorded = taken_at(name, path if kind == 'image' else None)
        if when is None and recorded:       # the season decides which birds to expect
            when = datetime.fromisoformat(recorded)
        try:
            with model_lock:
                result = engine.analyze(path, lat, lon, when, external=external, evidence=True)
        except ValueError as e:  # bad or unreadable input
            raise HTTPException(422, f'{name}: {e}')
        except Exception as e:
            traceback.print_exc()
            raise HTTPException(500, f'{name}: analysis failed ({type(e).__name__}). '
                                     'The file may be corrupt or in an unusual format.')
    result.update(file=name, sha256=sha.hexdigest(), recorded_at=recorded)
    return result


class ClusterItem(BaseModel):
    id: str = Field(max_length=40)
    kind: Literal['audio', 'image']
    embedding: str = Field(max_length=4000)
    unfamiliar: bool
    label: str = Field('', max_length=120)


class ClusterRequest(BaseModel):
    items: list[ClusterItem] = Field(max_length=1000)


@app.post('/cluster')
def cluster_uploads(req: ClusterRequest):
    from cluster import cluster
    try:
        return cluster([i.model_dump() for i in req.items], engine.cuts())
    except ValueError as e:  # bad base64, or fingerprints of different lengths
        raise HTTPException(422, f'a fingerprint could not be read ({e})')


@app.get('/lookup')
def lookup(name: str, lat: float = OOTY[0], lon: float = OOTY[1]):
    """GBIF records + Wikipedia summary for a species, fetched after /analyze?external=false
    so the identification can be shown first while this slower internet look-up runs."""
    name = name.strip()
    if not name or len(name) > 120:
        raise HTTPException(400, 'name must be a scientific name')
    if not (-90 <= lat <= 90 and -180 <= lon <= 180):
        raise HTTPException(400, 'lat/lon are out of range')
    from external import lookup as ext_lookup
    return ext_lookup(name, lat, lon)
