"""Canopy analysis service: upload one recording or camera-trap image, get a species back.

Run locally:   ml\\.venv\\Scripts\\python -m uvicorn server.app:app --port 7860
On Hugging Face Spaces it is started by the Dockerfile on port 7860.

    GET  /health   -> {"ok": true, "ready": bool, ...}
    POST /analyze  multipart: file, lat, lon, date (YYYY-MM-DD, optional), external (true/false)

Environment:
    ALLOWED_ORIGINS  comma-separated sites allowed to call this from a browser
                     (default: the Vercel site and localhost)
    CANOPY_AUDIO / CANOPY_IMAGES  set to 0 to switch a model off (saves memory)
"""
import os
import sys
import tempfile
import threading
import traceback
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'ml'))
from engine import OOTY, Engine, kind_of, parse_date  # noqa: E402

VERSION = '0.2.0'
MAX_MB = {'audio': 200, 'image': 50}
ORIGINS = [o.strip() for o in os.environ.get(
    'ALLOWED_ORIGINS',
    'https://canopy-nilgiri.vercel.app,http://localhost:5173,http://localhost:5174,http://127.0.0.1:5173',
).split(',') if o.strip()]

engine = Engine(audio=os.environ.get('CANOPY_AUDIO', '1') != '0',
                images=os.environ.get('CANOPY_IMAGES', '1') != '0')
model_lock = threading.Lock()  # the models are not thread-safe: one analysis at a time
state = {'ready': False, 'error': None}

app = FastAPI(title='Canopy analysis', version=VERSION)
app.add_middleware(CORSMiddleware, allow_origins=ORIGINS, allow_origin_regex=r'https://canopy-nilgiri(-[\w-]+)?\.vercel\.app',
                   allow_methods=['GET', 'POST'], allow_headers=['*'])


def _warm():
    try:
        with model_lock:
            engine.warm_up()
        state['ready'] = True
    except Exception as e:  # keep serving /health so the problem is visible
        state['error'] = f'{type(e).__name__}: {e}'
        traceback.print_exc()


@app.on_event('startup')
def startup():
    threading.Thread(target=_warm, daemon=True).start()


@app.get('/')
def index():
    return {'service': 'Canopy analysis', 'version': VERSION,
            'endpoints': {'GET /health': 'readiness', 'POST /analyze': 'multipart: file, lat, lon, date, external'}}


@app.get('/health')
def health():
    return {'ok': True, 'ready': state['ready'], 'error': state['error'], 'version': VERSION,
            'audio': engine.want_audio, 'images': engine.want_images,
            'trained_heads': sorted(engine.heads)}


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

    limit = MAX_MB[kind] * 1024 * 1024
    suffix = Path(name).suffix.lower()
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / f'upload{suffix}'
        size = 0
        with open(path, 'wb') as out:
            while chunk := file.file.read(1024 * 1024):
                size += len(chunk)
                if size > limit:
                    raise HTTPException(413, f'{name} is larger than {MAX_MB[kind]} MB')
                out.write(chunk)
        if size == 0:
            raise HTTPException(400, f'{name} is empty')
        if not state['ready'] and state['error']:
            raise HTTPException(503, f'models failed to load: {state["error"]}')
        try:
            with model_lock:
                result = engine.analyze(path, lat, lon, when, external=external)
        except ValueError as e:  # bad or unreadable input
            raise HTTPException(422, f'{name}: {e}')
        except Exception as e:
            traceback.print_exc()
            raise HTTPException(500, f'{name}: analysis failed ({type(e).__name__}). '
                                     'The file may be corrupt or in an unusual format.')
    result['file'] = name
    return result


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
