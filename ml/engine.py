"""Single-file analysis engine used by the upload service (server/app.py).

    eng = Engine()
    result = eng.analyze('clip.wav', lat=11.29, lon=76.59)

Models load once and stay in memory. Each upload goes through:
  1. local match   - BirdNET restricted to the Nilgiris / SpeciesNet geofenced to India,
                     plus a trained Nilgiri head if one exists (ml/models/, see train.py)
  2. wider search  - only when the local match is missing or weak: BirdNET's full
                     ~6,000-species list / SpeciesNet's scores before the India geofence
  3. local library  - photos only: compared with examples of 18 Nilgiri species using a self-supervised
                     model (local_id.py); confidence becomes the measured chance of being right
  4. external check - GBIF (has it been recorded near this site / in India?) and a
                     Wikipedia summary, for species-level answers (see external.py)
"""
import gc
import os
import sys
import time
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from labels import (ALWAYS_ALLOW, BIRDNET_PROXIES, CANOPY_SPECIES, NILGIRI_MAMMALS, NON_ANIMAL,  # noqa: E402
                    animal_group, best_key)
from local_id import SOUND_FROM  # noqa: E402

AUDIO_EXT = {'.wav', '.mp3', '.flac', '.ogg', '.m4a', '.aac', '.wma'}
IMAGE_EXT = {'.jpg', '.jpeg', '.png', '.bmp', '.tif', '.tiff', '.webp'}
OOTY = (11.41, 76.70)
KNOWN_AT, AMBIGUOUS_AT, WIDER_BELOW = 0.70, 0.40, 0.50
MODELS_DIR = Path(__file__).parent / 'models'


# ---------------------------------------------------------------- shared helpers
def import_birdnet():
    """Import birdnetlib without letting it hide the GPU from the rest of the process.

    birdnetlib sets CUDA_VISIBLE_DEVICES="" when it is first imported (to keep TensorFlow on
    the CPU). That would also hide the GPU from SpeciesNet in this process and from any
    subprocess started later. Initialise torch's CUDA first, then put the variable back.
    Every birdnetlib import in this project goes through here.
    """
    if 'birdnetlib.analyzer' not in sys.modules:
        saved = os.environ.get('CUDA_VISIBLE_DEVICES')
        try:
            import torch
            if torch.cuda.is_available():
                torch.cuda.init()
        except ImportError:
            pass
        import birdnetlib  # noqa: F401
        import birdnetlib.analyzer  # noqa: F401
        import birdnetlib.species  # noqa: F401
        if saved is None:
            os.environ.pop('CUDA_VISIBLE_DEVICES', None)
        else:
            os.environ['CUDA_VISIBLE_DEVICES'] = saved
    import birdnetlib
    return birdnetlib


def parse_taxon(s):
    """SpeciesNet class string 'uuid;class;order;family;genus;species;common name' -> (scientific, common)."""
    parts = (str(s).split(';') + [''] * 7)[:7]
    genus, species, common = parts[4], parts[5], parts[6]
    sci = f'{genus} {species}'.strip() if species else (genus or parts[3] or parts[2] or parts[1])
    return sci, common


def speciesnet_item(item, det_conf=0.2, raw=False):
    """One SpeciesNet prediction -> {key: (confidence, scientific, common)}.

    raw=True reads the classifier's own top classes (before the geofence) instead of
    the processed answer: that is the wider search.
    """
    found = {}

    def add(cls_string, score, fallback=''):
        sci, common = parse_taxon(cls_string) if cls_string else ('', fallback)
        key = best_key(sci, common)
        if score > found.get(key, (-1,))[0]:
            found[key] = (score, sci, common)

    if 'prediction' in item and not raw:  # older SpeciesNet: one answer per image
        add(item['prediction'], float(item.get('prediction_score', 0)))
    else:
        dets = [d for d in item.get('detections') or [] if float(d.get('conf', 0)) >= det_conf]
        for d in dets:
            if raw and d.get('raw_classifications'):
                rc = d['raw_classifications']
                for cls, sc in list(zip(rc.get('classes', []), rc.get('scores', [])))[:3]:
                    add(cls, float(sc))
                continue
            pc = d.get('processed_classification') or {}
            if pc.get('class'):
                add(pc['class'], float(pc.get('score', 0)))
            else:
                add('', float(d['conf']), d.get('label', 'animal'))
        if not dets and 'detections' in item:
            top = max([float(d.get('conf', 0)) for d in item['detections']] or [0])
            found['blank'] = (1 - top, '', 'blank')
    if len(found) > 1:  # an unnamed "animal" box says nothing new next to a named species
        found.pop('animal', None)
    return found


def area_scores(lat, lon, date=None):
    """BirdNET's location model: {scientific name: how likely it is here, 0-1}."""
    import_birdnet()
    from birdnetlib.species import SpeciesList
    week = -1
    if date:
        week = min(48, (date.month - 1) * 4 + min(4, (date.day - 1) // 7 + 1))
    return {d['scientific_name']: float(d.get('threshold') or 0)
            for d in SpeciesList().return_list(lon=lon, lat=lat, week_48=week, threshold=0.03)}


def allowed_species(lat, lon, date=None, scores=None):
    """BirdNET's species list for the location, plus Nilgiri endemics it under-predicts."""
    near = set(area_scores(lat, lon, date) if scores is None else scores)
    return near | {sci for _, sci, _ in CANOPY_SPECIES.values()} | ALWAYS_ALLOW


def status_for(key, conf):
    if key in NON_ANIMAL:
        return 'blank' if key == 'blank' else 'noise' if key == 'noise' else key
    if conf >= KNOWN_AT:
        return 'known'
    if conf >= AMBIGUOUS_AT:
        return 'ambiguous'
    return 'unknown'


def kind_of(path):
    ext = Path(path).suffix.lower()
    return 'audio' if ext in AUDIO_EXT else 'image' if ext in IMAGE_EXT else None


# ---------------------------------------------------------------- engine
class Engine:
    def __init__(self, audio=True, images=True, external=True, country='IND'):
        self.want_audio, self.want_images, self.use_external = audio, images, external
        self.country = country
        self._bn = self._sn = None
        self._allowed, self._scores = {}, {}
        self.heads = {}
        self._load_heads()
        import local_id
        self.local = local_id.load() or {}

    # models load lazily so the service starts fast and only loads what it needs
    def birdnet(self):
        if self._bn is None:
            import_birdnet()
            from birdnetlib.analyzer import Analyzer
            self._bn = Analyzer()
        return self._bn

    def speciesnet(self):
        if self._sn is None:
            from speciesnet import DEFAULT_MODEL, SpeciesNet
            self._sn = SpeciesNet(DEFAULT_MODEL, geofence=True)
        return self._sn

    def _load_heads(self):
        for kind in ('audio', 'image'):
            p = MODELS_DIR / f'head_{kind}.joblib'
            if p.is_file():
                import joblib
                self.heads[kind] = joblib.load(p)

    def warm_up(self):
        if self.want_audio:
            self.birdnet()
            self.allowed(*OOTY)
        if self.want_images:
            self.speciesnet()
            import ssl_embed
            if ssl_embed.available():
                ssl_embed._model()

    def cuts(self):
        import ssl_embed
        return {k: m['cut'] for k, m in self.local.items() if k == 'audio' or ssl_embed.available()}

    def allowed(self, lat, lon, date=None):
        k = (round(lat, 1), round(lon, 1), date.month if date else None)
        if k not in self._allowed:
            self._scores[k] = area_scores(lat, lon, date)
            self._allowed[k] = allowed_species(lat, lon, date, self._scores[k])
        return self._allowed[k]

    def habitat(self, kind, top, out_of_area, lat, lon, date):
        """Is this species expected at the site? A separate line of evidence from the sound or photo."""
        if out_of_area:
            return {'expected': False, 'score': 0.0, 'text': 'Not on the species list for this location'}
        if kind == 'image' and top['group'] == 'mammalia' and top['species_level'] and self.country == 'IND':
            return {'expected': True, 'score': None, 'text': 'On the Nilgiri mammal list'}
        if kind == 'image' and (top['group'] != 'aves' or not self.want_audio or not top['species_level']):
            return {'expected': True, 'score': None, 'text': 'Allowed by the India species filter' if self.country == 'IND' else f'Country filter: {self.country or "off"}'}
        self.allowed(lat, lon, date)
        score = self._scores[(round(lat, 1), round(lon, 1), date.month if date else None)].get(top['scientific'])
        if score is None:
            return {'expected': True, 'score': None, 'text': 'Known Nilgiri species (added by GhostWatch)'}
        return {'expected': True, 'score': round(score, 3), 'text': 'BirdNET location model for this site'}

    def expected_photo(self, sci, group, lat, lon, date):
        """Does a species named from a photo live around here? Mammals: the Nilgiri list. Birds: BirdNET's location model."""
        if self.country != 'IND' or ' ' not in (sci or ''):
            return True
        if group == 'mammalia':
            return sci.lower() in NILGIRI_MAMMALS
        if group == 'aves' and self.want_audio:
            return sci.lower() in {s.lower() for s in self.allowed(lat, lon, date)} or sci.lower() == 'gallus gallus domesticus'
        return True

    def name_photo(self, fp, said, conf):
        """Weigh the local library against SpeciesNet's answer. -> None to keep SpeciesNet's answer as it is, or
        {scientific, common, confidence, by, note}; confidence is the measured chance of being right."""
        from local_id import logit, photo_features, taxon_match
        m = self.local['image']
        name, p, sim = m['library'](fp)
        match = taxon_match(name, said, m['lineage'])
        mine = m['calibrated'](photo_features(p, sim, match))
        common = m['common'].get(name, name)
        theirs = m['speciesnet']([float(logit(conf))]) if ' ' in (said or '') else 0
        sure = match == 1 or name.lower() not in m['check']
        look = f"Looks most like the {m['examples'].get(name, 0)} example photos of {common} (similarity {sim:.2f})."
        if match == 1:
            return {'scientific': name, 'common': common, 'confidence': max(mine, theirs), 'by': 'both', 'note': look + ' SpeciesNet names the same species.'}
        if mine >= AMBIGUOUS_AT and mine >= theirs:
            doubt = '' if sure else ' It has close relatives here that the library has no examples of, and SpeciesNet did not confirm it, so a person should check.'
            return {'scientific': name, 'common': common, 'confidence': mine, 'by': 'library', 'sure': sure, 'note': look + doubt}
        if theirs:
            return {'scientific': said, 'common': None, 'confidence': theirs, 'by': 'speciesnet',
                    'note': f"Not close enough to any of the {len(m['examples'])} local species it has examples of, so SpeciesNet's answer stands."}
        return None

    @staticmethod
    def others(kind, items, top):
        """More than one animal in the file. Sound: other species heard clearly, and whether they call in the same
        3 seconds as the main one. Photo: how many animals were boxed."""
        if not top or top['key'] in NON_ANIMAL:
            return None
        if kind == 'image':
            n = sum(1 for b in items if b['label'] == 'animal')
            return {'animals': n} if n > 1 else None
        mine = {d['start_s'] for d in items if d['key'] == top['key'] and d['confidence'] >= AMBIGUOUS_AT}
        best, together = {}, set()
        for d in items:
            if d['key'] == top['key'] or d['key'] in NON_ANIMAL or not d['in_area'] or d['confidence'] < AMBIGUOUS_AT:
                continue
            if d['confidence'] > best.get(d['key'], {'confidence': 0})['confidence']:
                best[d['key']] = d
            if d['start_s'] in mine:
                together.add(d['key'])
        found = [{'key': k, 'common': d['common'], 'scientific': d['scientific'], 'confidence': d['confidence'],
                  'overlaps': k in together} for k, d in sorted(best.items(), key=lambda kv: -kv[1]['confidence'])]
        return {'species': found} if found else None

    # ------------------------------------------------------------ public
    def analyze(self, path, lat=OOTY[0], lon=OOTY[1], date=None, external=None, evidence=False, raw=False):
        """evidence=True also returns the spectrogram, call bands and fingerprint used by the dashboard.
        raw=True adds the supervised fingerprint and unscaled scores, for benchmark.py."""
        t0 = time.time()
        kind = kind_of(path)
        if kind is None:
            raise ValueError(f'unsupported file type: {Path(path).suffix or "(none)"}')
        if os.path.getsize(path) == 0:
            raise ValueError('the file is empty')
        if kind == 'audio':
            if not self.want_audio:
                raise ValueError('audio analysis is switched off on this server')
            local, wide, dets = self._audio(path, lat, lon, date)
        else:
            if not self.want_images:
                raise ValueError('image analysis is switched off on this server')
            local, wide, dets = self._image(path)
        t_model = time.time() - t0

        head = self.heads.get(kind)
        notes = []
        if head is not None and dets.get('embedding') is not None:
            hk, hc, inside = head.predict_one(dets['embedding'])
            if not inside:
                notes.append('Unlike anything in the Nilgiri training data, so the trained model was not used.')
            elif hc > local.get(hk, (0,))[0]:
                local[hk] = (hc, CANOPY_SPECIES.get(hk, ('', hk))[1], CANOPY_SPECIES.get(hk, (hk,))[0])
                notes.append('Nilgiri-trained model used.')
        dets.pop('embedding', None)
        seen = dets.pop('seen', None)
        samples, box = dets.pop('samples', None), dets.pop('box', None)

        # living things first (best confidence first), then blank / human / vehicle / noise
        def rank(d):
            return sorted(d.items(), key=lambda kv: (kv[0] in NON_ANIMAL, -kv[1][0]))

        def best_animal(d):
            return max([v[0] for k, v in d.items() if k not in NON_ANIMAL] or [0])

        ranked, source = rank(local), 'local'
        # SpeciesNet's "no answer" class is not an animal
        ranked = [r for r in ranked if 'cv result' not in r[0]] or [('animal', (.5, '', 'animal'))] if ranked else ranked
        if best_animal(local) < WIDER_BELOW and best_animal(wide) > best_animal(local):
            ranked, source = rank(wide), 'wider-search'
            notes.append('No confident Nilgiri match, so the wider species list was searched.')

        named, elsewhere = None, None
        if kind == 'image' and not raw and 'image' in self.local and seen and seen[3] != 'ResNet-50' and ranked and ranked[0][0] not in NON_ANIMAL:
            key, (conf, sci, common) = ranked[0]
            named = self.name_photo(seen[2], sci if ' ' in (sci or '') or sci else key, conf)
            if named:
                nk = best_key(named['scientific'], named['common'] or common)
                was = common or sci or key
                ranked = [(nk, (named['confidence'], named['scientific'], named['common'] or common))] + [r for r in ranked if r[0] != nk]
                local[nk], source = ranked[0][1], 'local'
                notes = [named['note']] + ([f'SpeciesNet alone said: {was}.'] if named['by'] == 'library' else [])
                # what SpeciesNet would say with no country filter: a visitor from elsewhere must not pass as a local animal
                free = max(((v[0], v[1], v[2] or v[1]) for k, v in wide.items() if k not in NON_ANIMAL and ' ' in (v[1] or '')), default=None)
                if named['by'] == 'library' and free and free[0] >= KNOWN_AT and free[1].lower() != named['scientific'].lower() and free[1].lower() not in NILGIRI_MAMMALS:
                    elsewhere = free            # strong evidence for another animal: the measured confidence no longer applies
                    local[nk] = (min(named['confidence'], .5),) + ranked[0][1][1:]
                    ranked[0] = (nk, local[nk])
                    notes.append(f'Closest species before the location filter: {free[2]} ({free[0]:.2f}), which is not expected here.')
        out_of_area, doubt = False, []
        if not ranked:
            top = None
            status = 'unknown'
            notes.append('Nothing was recognised in this file.')
        else:
            key, (conf, sci, common) = ranked[0]
            if not common and key in CANOPY_SPECIES:
                common = CANOPY_SPECIES[key][0]
            species_level = ' ' in (sci or '')
            top = {'key': key, 'scientific': sci, 'common': common or sci or key,
                   'confidence': round(conf, 4), 'canopy_id': key if key in CANOPY_SPECIES else None,
                   'species_level': species_level, 'group': animal_group(sci, common)}
            top['measured'] = bool(named) and not elsewhere         # is confidence a chance of being right, measured on labelled files?
            top['score'] = top['confidence']      # the model's own score; confidence may be replaced by a measured one below
            if kind == 'audio' and not raw and 'audio' in self.local and species_level and key in local and key not in NON_ANIMAL and conf >= SOUND_FROM:
                from local_id import sound_features
                n = sum(1 for d in dets['items'] if d['key'] == key and d['confidence'] >= .3)
                area = self.habitat(kind, top, False, lat, lon, date).get('score')
                conf = self.local['audio']['calibrated'](sound_features(conf, area, n))
                top['confidence'], top['measured'] = round(conf, 4), True
                notes.append(f"Heard in {n} moment{'s' if n != 1 else ''}; best BirdNET score {top['score']:.2f}.")
            status = status_for(key, top['score'])      # photos: the local library's score already is the measured one
            if named and not named.get('sure', True) and status == 'known':
                status = 'ambiguous'
            if key not in NON_ANIMAL and not species_level and status == 'known':
                status = 'ambiguous'
                notes.append('Identified to genus or family only, not to species.')
                raw_best = max(((v[0], v[2] or v[1]) for k, v in wide.items()
                                if k not in NON_ANIMAL and ' ' in (v[1] or '')), default=None)
                if raw_best:
                    notes.append(f'Closest species before the location filter: {raw_best[1]} '
                                 f'({raw_best[0]:.2f}), which is not expected here.')

            # "known" means known *here*: a confident match to a species that is not expected at this
            # site is a lead for a reviewer, not a confirmed record
            out_of_area = key not in NON_ANIMAL and (key not in local or (
                kind == 'image' and not raw and not self.expected_photo(sci, top['group'], lat, lon, date)))
            if out_of_area and status == 'known':
                status = 'ambiguous'
            if out_of_area:
                notes.append(f"{top['common']} is not expected at this site, so it is not treated as confirmed.")

        ev = None
        if evidence:
            if kind == 'audio':
                from evidence import audio_evidence
                ev = audio_evidence(samples, dets.get('items', []), top and top['key'], self.birdnet(), raw,
                                    None if raw else self.local.get('audio', {}).get('space'))
                # BirdNET can "hear" a species in plain static. Nothing recognised, or only a weak match to
                # a species not expected here, needs a sound that really stands out from the background.
                weak = top is None or (out_of_area and top['confidence'] < KNOWN_AT)
                heard = None if raw else self.local.get('audio', {}).get('heard')
                if status == 'known' and heard is not None:
                    from evidence import unpack
                    from local_id import sound_doubt
                    rivals = [d for d in dets['items'] if d['key'] != top['key'] and d['key'] not in NON_ANIMAL]
                    rival = max(rivals, key=lambda d: d['confidence'], default=None)
                    doubt = sound_doubt(rival['confidence'] if rival else 0, heard.nearest(unpack(ev.pop('plain'))), heard.cut)
                    if doubt:
                        status, top['measured'] = 'ambiguous', False
                    if 'several' in doubt:
                        notes.append(f"{rival['common']} was also heard ({rival['confidence']:.2f}), so a person should check which species this file is about.")
                    if 'novel' in doubt:
                        notes.append('Unlike any confirmed local recording, so the name is a suggestion and not an identification.')
                ev.pop('plain', None)
                if ev['machine'] or (weak and not ev['clear_call']):
                    status, out_of_area, doubt = 'noise', False, []
                    top = {**top, 'measured': False} if top else top
                    notes = ['A steady hum of constant loudness, as machines make and animals do not.' if ev['machine']
                             else 'No clear call stands out from the background in this clip.']
            else:
                from evidence import image_evidence
                ev = image_evidence(path, box, seen, raw)

        result = {
            'kind': kind, 'status': status, 'top': top, 'source': source,
            'candidates': [{'key': k, 'scientific': s, 'common': c or s or k, 'confidence': round(cf, 4)}
                           for k, (cf, s, c) in ranked[:5]],
            'detections': dets.get('items', []), 'others': self.others(kind, dets.get('items', []), top),
            'external': None, 'notes': notes, 'evidence': ev, 'out_of_area': out_of_area,
            # not confidently one of the species expected here: these are the files worth grouping
            'unfamiliar': status == 'unknown' or out_of_area or (status == 'ambiguous' and not top['species_level'])
                          or bool(elsewhere) or 'novel' in doubt,
            'habitat': self.habitat(kind, top, out_of_area, lat, lon, date) if top and top['key'] not in NON_ANIMAL else None,
        }
        if raw:     # everything the models said, so calibrate.py can replay the steps above
            result['answers'] = {'local': local, 'wide': wide}
        use_ext = self.use_external if external is None else external
        if use_ext and top and top['key'] not in NON_ANIMAL and top['scientific']:
            from external import lookup
            result['external'] = lookup(top['scientific'], lat, lon)
            if result['external'].get('out_of_range'):
                result['notes'].append(result['external']['out_of_range'])
        result['seconds'] = round(time.time() - t0, 2)
        result['timing'] = {'model_s': round(t_model, 2), 'internet_s': round(time.time() - t0 - t_model, 2)}
        return result

    # ------------------------------------------------------------ audio
    def _audio(self, path, lat, lon, date):
        analyzer = self.birdnet()
        from birdnetlib import Recording
        rec = Recording(analyzer, str(path), min_conf=0.1)
        failed = None
        try:
            rec.analyze()
        except Exception as e:  # unreadable / corrupt audio is a problem with the file, not the server
            failed = type(e).__name__
        if failed:
            # outside the except block, so nothing holds on to the open file and Windows can delete the upload
            del rec
            gc.collect()
            raise ValueError(f'the audio could not be read ({failed}); try WAV or FLAC if this is another format')
        if rec.ndarray is None or not len(rec.ndarray):
            raise ValueError('the recording holds no sound')
        allowed = self.allowed(lat, lon, date)
        local, wide, items = {}, {}, []
        for d in rec.detections:
            sci, common, conf = d['scientific_name'], d['common_name'], float(d['confidence'])
            key = BIRDNET_PROXIES.get(sci) or best_key(sci, common)
            in_area = sci in allowed or key in NON_ANIMAL or ' ' not in sci
            target = local if in_area else wide
            if conf > target.get(key, (-1,))[0]:
                target[key] = (conf, sci, common)
            items.append({'start_s': d['start_time'], 'end_s': d['end_time'], 'key': key,
                          'scientific': sci, 'common': common, 'confidence': round(conf, 4),
                          'in_area': in_area})
        # the wider search may also hold species already found locally: merge, keep the best
        for k, v in local.items():
            if v[0] > wide.get(k, (-1,))[0]:
                wide[k] = v
        out = {'items': items, 'samples': rec.ndarray}
        if 'audio' in self.heads:
            from embed import audio_embedding
            out['embedding'] = audio_embedding(self.birdnet(), path)
        return local, wide, out

    # ------------------------------------------------------------ images
    def _image(self, path):
        # a cut-off upload still decodes as a grey picture, which the detector calls "blank"
        # (SpeciesNet's libraries switch on LOAD_TRUNCATED_IMAGES globally, so check strictly here)
        from PIL import Image, ImageFile
        lenient = ImageFile.LOAD_TRUNCATED_IMAGES
        ImageFile.LOAD_TRUNCATED_IMAGES = False
        try:
            with Image.open(path) as im:
                im.load()
        except Exception:       # the library's own message holds the server's file path
            raise ValueError('the image is damaged or incomplete') from None
        finally:
            ImageFile.LOAD_TRUNCATED_IMAGES = lenient
        sn = self.speciesnet()
        out = sn.predict(filepaths=[str(path)], country=self.country or None,
                         run_mode='single_thread', progress_bars=False)
        items = (out or {}).get('predictions') or []
        if not items:
            raise ValueError('the image could not be analysed')
        item = items[0]
        if item.get('failures') and not item.get('detections'):
            raise ValueError(f"the image could not be read ({', '.join(map(str, item['failures']))})")
        local = speciesnet_item(item)
        wide = speciesnet_item(item, raw=True)
        boxes = [{'label': d.get('label'), 'conf': round(float(d.get('conf', 0)), 4), 'bbox': d.get('bbox'),
                  'species': parse_taxon((d.get('processed_classification') or {}).get('class', ''))[1] or None}
                 for d in item.get('detections') or [] if float(d.get('conf', 0)) >= 0.2]
        from embed import best_box, image_embedding
        box = best_box(item)
        from evidence import look
        out = {'items': boxes, 'box': box, 'seen': look(path, box)}
        if 'image' in self.heads:
            out['embedding'] = image_embedding(path, out['box'])
        return local, wide, out


def parse_date(s):
    return datetime.strptime(s, '%Y-%m-%d') if s else None
