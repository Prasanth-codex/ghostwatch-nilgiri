"""Run the analysis service on Modal, so uploads work while the laptop is off.

    server\\.venv\\Scripts\\modal setup                       # once: log in
    server\\.venv\\Scripts\\modal deploy server\\modal_app.py  # prints the fixed https address

Same code, models and versions as on the laptop, on ordinary processors. It sleeps after 10 quiet minutes and
wakes on the next request, so only working time is charged. The fitted files (ml/models/nilgiri.joblib and
the DINOv2 weights) are not in git: they are copied from this laptop when deploying.
"""
from pathlib import Path

import modal

APP = '/app'
image = (
    modal.Image.debian_slim(python_version='3.11')
    .apt_install('ffmpeg', 'libgl1', 'libglib2.0-0', 'libsndfile1')
    .pip_install('torch==2.6.0', 'torchvision==0.21.0', index_url='https://download.pytorch.org/whl/cpu')
    .pip_install('speciesnet==5.0.6', 'birdnetlib==0.18.1', 'tensorflow==2.20.0', 'librosa==0.11.0', 'resampy==0.4.3',
                 'numpy==2.4.6', 'scipy==1.17.1', 'scikit-learn==1.9.1', 'pandas==3.0.6', 'pillow==13.0.0', 'joblib==1.6.0',
                 'kagglehub==1.0.3', 'fastapi==0.118.3', 'python-multipart==0.0.37')
    # the visitor's address comes from Modal itself here, not from a Cloudflare header that anyone could write
    .env({'CLIENT_IP_HEADER': '', 'OMP_NUM_THREADS': '4', 'TF_CPP_MIN_LOG_LEVEL': '2', 'PYTHONUNBUFFERED': '1'})
)

# while building: fetch the public model files, so waking up needs no downloads
image = image.run_commands(
    "python -c 'from speciesnet import DEFAULT_MODEL, SpeciesNet; SpeciesNet(DEFAULT_MODEL, geofence=True)'")

if modal.is_local():
    ROOT = Path(__file__).resolve().parent.parent
    needed = [ROOT / 'ml/models/nilgiri.joblib', ROOT / 'ml/models/ssl/dinov2_vits14_pretrain.pth']
    for f in needed:
        if not f.is_file():
            raise SystemExit(f'{f} is missing: run ml/calibrate.py first')
    for f in [*sorted((ROOT / 'ml').glob('*.py')), *needed, ROOT / 'server/app.py']:
        image = image.add_local_file(f, f'{APP}/{f.relative_to(ROOT).as_posix()}')

app = modal.App('ghostwatch-analysis')


# One computer at most: the spending stays bounded, and the per-visitor limits in server/app.py hold.
@app.function(image=image, cpu=(2, 4), memory=(6144, 10240), max_containers=1, scaledown_window=600, timeout=900)
@modal.concurrent(max_inputs=50)
@modal.asgi_app()
def web():
    import sys
    sys.path.insert(0, APP)
    from server.app import app as service
    return service
