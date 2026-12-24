"""Embeddings ("fingerprints") for training a small Nilgiri classifier on top of the big models.

Audio : BirdNET's own 1024-number embedding, averaged over the clip's 3-second windows.
Images: an ImageNet ResNet-50 embedding (2048 numbers) of the animal cropped by MegaDetector,
        or of the whole frame when nothing is detected.

The trained classifier (Head) is saved by train.py to ml/models/head_<kind>.joblib and
loaded by engine.py, which then uses it alongside BirdNET / SpeciesNet.
"""
import numpy as np


class Head:
    """Logistic-regression classifier over embeddings, with an "I don't know" rule; saved with joblib.

    A classifier trained on N species always answers with one of them, often at high
    confidence, even for a sound or animal it has never seen. So the head also stores,
    for each class, the centre of its training embeddings and how far training examples
    usually lie from it. An upload further away than that is outside what the head
    knows: it abstains and the big model's answer stands.
    """

    def __init__(self, model, classes, kind, cv_report=None, X=None, y=None, slack=1.25, pct=95):
        self.model, self.classes, self.kind, self.cv_report = model, list(classes), kind, cv_report
        self.centres, self.radius = {}, {}
        if X is not None:
            Z = self._scaled(X)
            for c in self.classes:
                zc = Z[np.asarray(y) == c]
                centre = zc.mean(axis=0)
                d = np.linalg.norm(zc - centre, axis=1)
                self.centres[c] = centre
                # with very few examples the spread is unreliable: never smaller than the median class radius
                self.radius[c] = float(np.percentile(d, pct) * slack) if len(d) > 1 else None
            known = [r for r in self.radius.values() if r]
            fallback = float(np.median(known)) if known else 0.0
            self.radius = {c: max(r or 0.0, fallback) for c, r in self.radius.items()}

    def _scaled(self, X):
        X = np.asarray(X, dtype=np.float32)
        steps = getattr(self.model, 'named_steps', {})
        return steps['standardscaler'].transform(X) if 'standardscaler' in steps else X

    def predict_one(self, emb):
        """-> (class, probability, inside) where inside=False means the head should be ignored."""
        x = np.asarray(emb, dtype=np.float32).reshape(1, -1)
        p = self.model.predict_proba(x)[0]
        i = int(np.argmax(p))
        c = self.classes[i]
        inside = True
        if c in self.centres:
            inside = float(np.linalg.norm(self._scaled(x)[0] - self.centres[c])) <= self.radius[c]
        return c, float(p[i]), inside


# ---------------------------------------------------------------- audio
def _keep_intermediates(analyzer):
    """BirdNET's embedding is an intermediate layer. TensorFlow 2.20's interpreter frees those
    after each run ("Tensor data is null"), so reload the same model with them preserved.
    The output layer is unchanged, so species analysis with this analyzer still works."""
    if getattr(analyzer, '_canopy_preserve', False):
        return
    from engine import import_birdnet
    import_birdnet()
    import birdnetlib.analyzer as bn
    analyzer.interpreter = bn.tflite.Interpreter(model_path=analyzer.model_path, num_threads=1,
                                                 experimental_preserve_all_tensors=True)
    analyzer.interpreter.allocate_tensors()
    analyzer._canopy_preserve = True


def audio_embedding(analyzer, path):
    from birdnetlib import Recording
    _keep_intermediates(analyzer)
    rec = Recording(analyzer, str(path))
    rec.extract_embeddings()
    vecs = [e['embeddings'] for e in rec.embeddings]
    if not vecs:
        raise ValueError('no audio windows to embed')
    return np.mean(np.asarray(vecs, dtype=np.float32), axis=0)


# ---------------------------------------------------------------- images
_RESNET = None


def _resnet():
    global _RESNET
    if _RESNET is None:
        import torch
        from torchvision.models import ResNet50_Weights, resnet50
        w = ResNet50_Weights.IMAGENET1K_V2
        m = resnet50(weights=w)
        m.fc = torch.nn.Identity()
        dev = 'cuda' if torch.cuda.is_available() else 'cpu'
        _RESNET = (m.eval().to(dev), w.transforms(), dev)
    return _RESNET


def upright(im):
    """Phones often store a photo sideways with a note saying how to turn it. The detector turns it before drawing its
    box, so it must be turned here too or the box lands on the wrong part of the picture."""
    from PIL import ImageOps
    return ImageOps.exif_transpose(im).convert('RGB')


def crop(im, bbox=None):
    """bbox: MegaDetector [x, y, w, h] as fractions of the image; crops the animal with a margin."""
    if bbox:
        W, H = im.size
        x, y, w, h = bbox
        m = 0.1  # keep a little context around the animal
        box = (max(0, (x - m * w) * W), max(0, (y - m * h) * H),
               min(W, (x + w * (1 + m)) * W), min(H, (y + h * (1 + m)) * H))
        if box[2] - box[0] >= 16 and box[3] - box[1] >= 16:
            im = im.crop(box)
    return im


def image_embedding(path, bbox=None):
    import torch
    from PIL import Image
    model, tf, dev = _resnet()
    with Image.open(path) as im:
        im = crop(upright(im), bbox)
        with torch.no_grad():
            v = model(tf(im).unsqueeze(0).to(dev))[0]
    return v.float().cpu().numpy()


def best_box(item, det_conf=0.2):
    """The highest-confidence animal box from one SpeciesNet prediction, or None."""
    dets = [d for d in item.get('detections') or [] if float(d.get('conf', 0)) >= det_conf
            and d.get('label') == 'animal' and d.get('bbox')]
    return max(dets, key=lambda d: float(d['conf']))['bbox'] if dets else None
