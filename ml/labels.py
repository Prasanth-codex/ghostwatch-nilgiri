"""Label normalisation shared by predict.py and evaluate.py.

Models and answer files name species differently ("Nilgiri Laughingthrush",
"Montecincla cachinnans", "nlt", "nilgiri_laughingthrush"). Everything is
reduced to one canonical key so predictions and truth can be compared.
Canopy's own species IDs (js/data.js) are used where we have them; any other
species falls back to its lower-cased scientific (or common) name.
"""
import re

# Canopy id -> (common name, scientific name, extra aliases)
CANOPY_SPECIES = {
    'nlt': ('Nilgiri laughingthrush', 'Montecincla cachinnans', ['Trochalopteron cachinnans', 'Strophocincla cachinnans', 'Black-chinned laughingthrush']),
    'nlp': ('Nilgiri pipit', 'Anthus nilghiriensis', []),
    'pfp': ('Paddyfield pipit', 'Anthus rufulus', []),
    'tahr': ('Nilgiri tahr', 'Nilgiritragus hylocrius', ['Hemitragus hylocrius']),
    'mwt': ('Malabar whistling thrush', 'Myophonus horsfieldii', ['Malabar whistling-thrush']),
    'gaur': ('Indian gaur', 'Bos gaurus', ['Gaur']),
    'rtin': ('Nilgiri bush frog', 'Raorchestes tinniens', []),
    'nfc': ('Nilgiri flycatcher', 'Eumyias albicaudatus', ['Nilgiri verditer flycatcher']),
    'wbs': ('White-bellied sholakili', 'Sholicola albiventris', ['White-bellied shortwing', 'Brachypteryx major', 'Myiomela albiventris']),
    'nwp': ('Nilgiri wood pigeon', 'Columba elphinstonii', ['Nilgiri wood-pigeon']),
    'gjf': ('Grey junglefowl', 'Gallus sonneratii', ['Gray junglefowl']),
    'sambar': ('Sambar', 'Rusa unicolor', ['Sambar deer', 'Cervus unicolor']),
    'leopard': ('Indian leopard', 'Panthera pardus fusca', ['Leopard', 'Panthera pardus']),
}

# Non-animal outcomes. Camera-trap answer keys often call these "empty" etc.
NON_ANIMAL = {
    'blank': ['empty', 'none', 'no animal', 'nothing', 'false trigger', 'vegetation', 'background'],
    'human': ['person', 'people', 'homo sapiens'],
    'vehicle': ['car', 'truck', 'motorbike'],
    'noise': ['rain', 'wind', 'engine', 'gun', 'dog', 'siren', 'human vocal', 'human non vocal', 'human whistle',
              'power tools', 'fireworks', 'insect chorus'],
}


# BirdNET (v2.4) has no class for some Nilgiri endemics. Where the only member of
# the genus in the Nilgiris is the endemic, BirdNET's nearest relative is read as it.
# (Nilgiri pipit and Nilgiri wood pigeon have no safe stand-in: pipits stay separate.)
BIRDNET_PROXIES = {
    'Montecincla fairbanki': 'nlt',  # Palani laughingthrush -> Nilgiri laughingthrush
}

# Species BirdNET's location filter drops near Ooty although they live there.
ALWAYS_ALLOW = {'Eumyias albicaudatus', 'Sholicola albiventris', 'Sholicola major', 'Dicaeum concolor',
                'Myophonus horsfieldii', 'Anthus rufulus', 'Gallus sonneratii', *BIRDNET_PROXIES}


def _norm(s):
    s = str(s).strip().lower().replace('_', ' ').replace('-', ' ')
    s = re.sub(r'[^a-z0-9 ]+', ' ', s)
    return re.sub(r'\s+', ' ', s).strip()


ALIASES = {}
for cid, (common, sci, extra) in CANOPY_SPECIES.items():
    for name in [cid, common, sci, *extra]:
        ALIASES[_norm(name)] = cid
for key, extra in NON_ANIMAL.items():
    for name in [key, *extra]:
        ALIASES[_norm(name)] = key


def canonical(label, extra_aliases=None):
    """Return the canonical key for a label from a model or an answer file."""
    n = _norm(label)
    if extra_aliases and n in extra_aliases:
        return extra_aliases[n]
    if n in ALIASES:
        return ALIASES[n]
    # BirdNET labels look like "Montecincla cachinnans_Nilgiri Laughingthrush"
    if '_' in str(label):
        for part in str(label).split('_'):
            if _norm(part) in ALIASES:
                return ALIASES[_norm(part)]
        return _norm(str(label).split('_')[0])
    return n


def best_key(sci, common):
    """Canonical key from a model's scientific + common name: a known alias wins."""
    for name in (sci, common):
        if name and _norm(name) in ALIASES:
            return ALIASES[_norm(name)]
    return _norm(sci) if sci else _norm(common)


def load_alias_file(path):
    """Optional CSV 'alias,canonical' for the organisers' own label names."""
    import csv
    out = {}
    with open(path, newline='', encoding='utf-8-sig') as f:
        for row in csv.reader(f):
            if len(row) >= 2 and row[0].strip() and not row[0].startswith('#'):
                out[_norm(row[0])] = canonical(row[1])
    return out
