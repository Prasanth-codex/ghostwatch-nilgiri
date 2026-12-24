"""Evidence returned with each upload, so the dashboard shows the real file and not a drawing:
a spectrogram of the clip around the call, the frequency band of each call, the time it was
recorded, and a compact fingerprint (embedding) used to group similar unknowns (cluster.py).
"""
import base64
import io
import re
import tempfile
from datetime import datetime, timedelta
from pathlib import Path

import numpy as np

RATE = 48000          # BirdNET works on 48 kHz mono samples
FMAX = 10000          # the dashboard draws 0-10 kHz
FMIN = 300            # below this is mostly wind and handling noise
WINDOW_S, SEGMENT_S = 3, 30
CLEAR_AT = 0.4        # a second species in the same window counts as an overlapping call from this score
CALL_DB = 15          # static and simulated wind gusts peak at 14 dB above their own background; calls go well past it
STEADY = 0.02


def spectrum(y):
    """Power spectrogram up to FMAX -> (frequencies, power[freq, time])."""
    from scipy.signal import spectrogram
    if len(y) < 1024:
        y = np.pad(y, (0, 1024 - len(y)))
    f, _, p = spectrogram(np.asarray(y, dtype=np.float32), fs=RATE, nperseg=1024, noverlap=512, detrend=False)
    keep = f <= FMAX
    return f[keep], p[keep] + 1e-14


def background(y):
    """Typical power per frequency, from up to 60 windows spread over the clip."""
    n = WINDOW_S * RATE
    starts = np.unique(np.linspace(0, max(0, len(y) - n), 60).astype(int))
    return np.median(np.concatenate([spectrum(y[s:s + n])[1] for s in starts], axis=1), axis=1)


def contrast_db(y, bg):
    """How far the strongest 0.1% of this window stands out above the clip's own background."""
    f, p = spectrum(y)
    band = f >= FMIN
    return float(10 * np.log10(np.percentile(p[band] / bg[band, None], 99.9)))


def is_tonal(bg):
    """A steady tone (a cricket, a frog chorus) fills the whole clip and so hides in the background."""
    db = 10 * np.log10(bg[6:])
    smooth = np.array([np.median(db[max(0, i - 15):i + 16]) for i in range(len(db))])
    return float((db - smooth).max()) > 15


def is_machine(y):
    """A hum that never changes loudness (generator, transformer, test tone). Animal calls come and go: across real
    recordings the loudness of 50 ms slices varies far more than this."""
    n = RATE // 20
    m = len(y) // n
    if m < 20:
        return False
    e = np.sqrt((np.asarray(y[:m * n], dtype=np.float64).reshape(m, n) ** 2).mean(axis=1))
    return bool(e.mean() > 1e-4 and e.std() / e.mean() < STEADY)


def call_band(y, bg):
    """[low, high] kHz holding the middle 80% of the energy that rises above the background."""
    f, p = spectrum(y)
    band = f >= FMIN
    over = p[band] / bg[band, None]
    e = np.where(over > 4, p[band], 0).sum(axis=1)
    if e.sum() <= 0:
        return None
    c = np.cumsum(e) / e.sum()
    lo, hi = f[band][np.searchsorted(c, .1)], f[band][min(len(c) - 1, np.searchsorted(c, .9))]
    return [round(max(0.0, lo / 1000 - .1), 2), round(min(FMAX / 1000, hi / 1000 + .1), 2)]


def spectrogram_jpeg(y, width=900, height=220):
    """Dark = loud, on white. Returned as a data URL."""
    from PIL import Image
    _, p = spectrum(y)
    db = 10 * np.log10(p)
    lo, hi = np.percentile(db, 30), np.percentile(db, 99.8)
    g = 255 - 255 * np.clip((db - lo) / max(hi - lo, 1e-6), 0, 1)
    im = Image.fromarray(g[::-1].astype(np.uint8)).resize((width, height), Image.BILINEAR)
    buf = io.BytesIO()
    im.save(buf, 'JPEG', quality=78)
    return 'data:image/jpeg;base64,' + base64.b64encode(buf.getvalue()).decode()


def loudest_window(y, bg):
    n = WINDOW_S * RATE
    starts = range(0, max(1, len(y) - n // 2), n)
    return max(starts, key=lambda s: contrast_db(y[s:s + n], bg)) / RATE


def audio_evidence(y, detections, top_key, analyzer, raw=False, space=None):
    """y: the clip's 48 kHz samples. detections: engine items. Focuses on the best detection of
    the top species, or on the most distinct moment when nothing was recognised."""
    y = np.asarray(y, dtype=np.float32)
    bg = background(y)
    mine = [d for d in detections if d['key'] == top_key]
    loud = loudest_window(y, bg)
    clip = lambda s: y[int(s * RATE):int((s + WINDOW_S) * RATE)]  # noqa: E731
    focus, best_hit = loud, max(mine, key=lambda d: d['confidence'], default=None)
    # a weak guess made during a quiet moment is no reason to look away from the real sound
    if best_hit and (best_hit['confidence'] >= .7 or contrast_db(clip(best_hit['start_s']), bg) >= CALL_DB):
        focus = best_hit['start_s']
    total = len(y) / RATE
    start = min(max(0.0, focus - SEGMENT_S / 3), max(0.0, total - SEGMENT_S))
    end = min(total, start + SEGMENT_S)
    cut = lambda a, b: y[int(a * RATE):int(b * RATE)]  # noqa: E731
    window = cut(focus, focus + WINDOW_S)

    # The best species in each 3 s window, plus any other species heard clearly in the same window (overlapping
    # calls). Neighbouring windows of the same species are joined.
    seen, best = {}, {}
    for d in detections:
        if d['end_s'] > start and d['start_s'] < end:
            w = (d['start_s'], d['key'])
            if d['confidence'] > seen.get(w, {'confidence': 0})['confidence']:
                seen[w] = d
            if d['confidence'] > best.get(d['start_s'], {'confidence': 0})['confidence']:
                best[d['start_s']] = d
    drawn = [d for (s, k), d in seen.items() if best[s]['key'] == k or d['confidence'] >= CLEAR_AT]
    events, last = [], {}
    for d in sorted(drawn, key=lambda d: (d['start_s'], -d['confidence'])):
        prev = last.get(d['key'])
        if prev and d['start_s'] <= prev['end_s'] + .01:
            prev['end_s'] = d['end_s']
            prev['confidence'] = max(prev['confidence'], d['confidence'])
        else:
            last[d['key']] = {k: d[k] for k in ('key', 'common', 'confidence', 'start_s', 'end_s')}
            events.append(last[d['key']])
    for e in events:
        band = call_band(cut(e['start_s'], e['end_s']), bg) or [0.3, 10]
        e.update(t0=round(max(0, e.pop('start_s') - start), 2), t1=round(min(end, e.pop('end_s')) - start, 2),
                 f0=band[0], f1=band[1])

    segment = cut(start, end)
    step = max(1, len(segment) // 300)
    fp = window_embedding(analyzer, window)
    peaks = np.abs(segment[:len(segment) // step * step].reshape(-1, step)).max(axis=1) if len(segment) else np.zeros(1)
    return {
        'spectrogram': spectrogram_jpeg(segment), 'segment_start_s': round(start, 2),
        'segment_s': round(end - start, 2), 'duration_s': round(total, 2), 'fmax_khz': FMAX / 1000,
        'peaks': [round(float(v), 3) for v in peaks / max(float(peaks.max()), 1e-9)],
        'events': events, 'focus_s': round(float(focus), 2), 'band_khz': call_band(window, bg),
        'contrast_db': round(contrast_db(window, bg), 1),
        'clear_call': bool(np.abs(y).max() > 1e-4 and (contrast_db(clip(loud), bg) >= CALL_DB or is_tonal(bg))),
        'machine': is_machine(y),
        'embedding': pack(space(fp) if space else fp), 'fingerprint': 'BirdNET, locally corrected' if space else 'BirdNET',
        'quality': audio_quality(y, contrast_db(clip(loud), bg)), **({'supervised': pack(fp)} if raw else {'plain': pack(fp)}),
    }


def audio_quality(y, contrast):
    """Things that make a clip less trustworthy, in plain words."""
    flags = []
    top = float(np.abs(y).max()) if len(y) else 0.0
    if top < .01:
        flags.append('very quiet recording')
    elif float(np.mean(np.abs(y) >= .99 * top)) > .002 and top > .9:
        flags.append('recording is distorted (too loud)')
    if contrast < CALL_DB:
        flags.append('calls hardly stand out from the background')
    if len(y) < WINDOW_S * RATE:
        flags.append('shorter than 3 seconds')
    return flags


def look(path, box):
    """The animal's cut-out, its fingerprint and the name of the model that made it."""
    import ssl_embed
    from PIL import Image
    from embed import crop, image_embedding, upright
    with Image.open(path) as im:
        im = upright(im)
        animal, size = crop(im, box), im.size
    if ssl_embed.available():
        return animal, size, ssl_embed.image_fingerprint(animal), ssl_embed.NAME
    return animal, size, image_embedding(path, box), 'ResNet-50'


def image_evidence(path, box, seen, raw=False):
    animal, size, fp, name = seen
    out = {'embedding': pack(fp), 'fingerprint': name, 'quality': image_quality(animal, size, box)}
    if raw:
        from embed import image_embedding
        out.update(supervised=pack(image_embedding(path, box)), sharpness=sharpness(animal))
    return out


def sharpness(im):
    """How much fine detail there is, at a fixed size so large and small photos compare fairly."""
    g = np.asarray(im.convert('L').resize((256, 256)), dtype=np.float32)
    lap = 4 * g[1:-1, 1:-1] - g[:-2, 1:-1] - g[2:, 1:-1] - g[1:-1, :-2] - g[1:-1, 2:]
    return round(float(lap.std() / max(g.std(), 8)), 3)


# 262 test photos: none of the originals fall below this; blurred by 1% of their width 99.6% do, by 0.5% 41% do.
BLURRED = 0.12


def image_quality(animal, size, box):
    flags = []
    if sharpness(animal) < BLURRED:
        flags.append('blurred')
    light = float(np.asarray(animal.convert('L')).mean())
    if light < 25:
        flags.append('very dark')
    elif light > 235:
        flags.append('over-exposed')
    if box:
        x, y, w, h = box
        if min(w * size[0], h * size[1]) < 60:
            flags.append('animal is very small in the frame')
        if x < .005 or y < .005 or x + w > .995 or y + h > .995:
            flags.append('animal is cut off by the edge of the frame')
    return flags


def window_embedding(analyzer, window):
    """BirdNET's embedding of one 3-second window (the call itself, not the whole clip)."""
    import soundfile
    from embed import audio_embedding
    n = WINDOW_S * RATE
    with tempfile.TemporaryDirectory() as tmp:
        p = Path(tmp) / 'window.wav'
        soundfile.write(p, np.pad(window, (0, max(0, n - len(window))))[:n], RATE)
        return audio_embedding(analyzer, p)


# ---------------------------------------------------------------- compact fingerprints
def pack(v):
    """Embedding -> base64 int8. Only its direction matters (cosine similarity), so 1 byte per number is enough."""
    v = np.asarray(v, dtype=np.float32)
    return base64.b64encode(np.round(v / max(float(np.abs(v).max()), 1e-9) * 127).astype(np.int8).tobytes()).decode()


def unpack(s):
    v = np.frombuffer(base64.b64decode(s, validate=True), dtype=np.int8).astype(np.float32)
    n = np.linalg.norm(v)
    if not n:
        raise ValueError('empty embedding')
    return v / n


# ---------------------------------------------------------------- when was it recorded?
def _past(t):
    """A clock set to the future is a wrong clock (a day's grace for time zones)."""
    return t.isoformat() if t <= datetime.now() + timedelta(days=1) else None


def taken_at(name, path=None):
    """From the photo's EXIF, or a recorder-style file name (AudioMoth 20261219_061420.WAV). None if unknown."""
    text = None
    if path is not None:
        try:
            from PIL import Image
            with Image.open(path) as im:
                ex = im.getexif()
                text = ex.get_ifd(0x8769).get(36867) or ex.get(306)
        except Exception:
            text = None
    if text:
        try:
            return _past(datetime.strptime(str(text).strip('\x00 '), '%Y:%m:%d %H:%M:%S'))
        except ValueError:
            pass
    m = re.search(r'(?<!\d)((?:19|20)\d{6})[_\-T ]?(\d{6})(?!\d)', str(name))
    if m:
        try:
            return _past(datetime.strptime(m[1] + m[2], '%Y%m%d%H%M%S'))
        except ValueError:
            pass
    return None
