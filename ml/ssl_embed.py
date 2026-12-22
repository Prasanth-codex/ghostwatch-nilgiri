"""Self-supervised photo fingerprints: what an animal *looks like*, learned without any species labels.

DINOv2 ViT-S/14 (Meta) learned by matching views of 142 million unlabelled photos. 384 numbers per animal.
SpeciesNet can only place a photo among species it was taught. DINOv2 was never taught any, so two photos of an animal
nobody has labelled still land close together, and a dozen examples are enough to teach it a new local species.

For sound, BirdAVES (self-supervised) was tested the same way and told species apart less well than BirdNET's own
fingerprint (0.64 against 0.82), so it is not used. Sound uses BirdNET's fingerprint, corrected with unlabelled recordings
(local_id.Space).
"""
from pathlib import Path

import numpy as np

FILE = Path(__file__).parent / 'models' / 'ssl' / 'dinov2_vits14_pretrain.pth'
NAME = 'DINOv2 (self-supervised)'
_dino = None


def available():
    return FILE.is_file()


def _device():
    import torch
    return 'cuda' if torch.cuda.is_available() else 'cpu'


def _vit():
    """DINOv2's ViT-S/14, written out here so no code has to be downloaded; every weight must match by name."""
    import torch
    from torch import nn
    import torch.nn.functional as F

    class Scale(nn.Module):
        def __init__(self):
            super().__init__()
            self.gamma = nn.Parameter(torch.ones(384))

        def forward(self, x):
            return x * self.gamma

    class Attention(nn.Module):
        def __init__(self):
            super().__init__()
            self.qkv, self.proj = nn.Linear(384, 1152), nn.Linear(384, 384)

        def forward(self, x):
            b, n, c = x.shape
            q, k, v = self.qkv(x).reshape(b, n, 3, 6, 64).permute(2, 0, 3, 1, 4)
            return self.proj(F.scaled_dot_product_attention(q, k, v).transpose(1, 2).reshape(b, n, c))

    class Mlp(nn.Module):
        def __init__(self):
            super().__init__()
            self.fc1, self.fc2 = nn.Linear(384, 1536), nn.Linear(1536, 384)

        def forward(self, x):
            return self.fc2(F.gelu(self.fc1(x)))

    class Block(nn.Module):
        def __init__(self):
            super().__init__()
            self.norm1, self.norm2 = nn.LayerNorm(384, eps=1e-6), nn.LayerNorm(384, eps=1e-6)
            self.attn, self.mlp, self.ls1, self.ls2 = Attention(), Mlp(), Scale(), Scale()

        def forward(self, x):
            x = x + self.ls1(self.attn(self.norm1(x)))
            return x + self.ls2(self.mlp(self.norm2(x)))

    class ViT(nn.Module):
        def __init__(self):
            super().__init__()
            self.cls_token = nn.Parameter(torch.zeros(1, 1, 384))
            self.mask_token = nn.Parameter(torch.zeros(1, 384))
            self.pos_embed = nn.Parameter(torch.zeros(1, 1370, 384))
            self.patch_embed = nn.ModuleDict({'proj': nn.Conv2d(3, 384, 14, 14)})
            self.blocks = nn.ModuleList(Block() for _ in range(12))
            self.norm = nn.LayerNorm(384, eps=1e-6)

        def forward(self, x):
            x = self.patch_embed['proj'](x)
            h, w = x.shape[-2:]
            pos = self.pos_embed[:, 1:].reshape(1, 37, 37, 384).permute(0, 3, 1, 2)
            pos = F.interpolate(pos, size=(h, w), mode='bicubic', antialias=False).flatten(2).transpose(1, 2)
            x = torch.cat([self.cls_token + self.pos_embed[:, :1], x.flatten(2).transpose(1, 2) + pos], dim=1)
            for b in self.blocks:
                x = b(x)
            return self.norm(x)[:, 0]

    m = ViT()
    m.load_state_dict(torch.load(FILE, map_location='cpu', weights_only=True), strict=True)
    return m


def _model():
    global _dino
    if _dino is None:
        _dino = _vit().eval().to(_device())
    return _dino


def image_fingerprint(im):
    """im: a PIL image, already cropped to the animal."""
    import torch
    im = im.convert('RGB').resize((224, 224), 3)
    x = (np.asarray(im, dtype=np.float32) / 255 - [0.485, 0.456, 0.406]) / [0.229, 0.224, 0.225]
    with torch.no_grad():
        v = _model()(torch.from_numpy(x.astype(np.float32)).permute(2, 0, 1)[None].to(_device()))[0]
    return v.float().cpu().numpy()
