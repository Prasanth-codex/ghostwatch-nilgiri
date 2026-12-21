# Canopy analysis service on a Hugging Face Space (Docker SDK, free CPU hardware).
# Built from the folder that scripts/stage_hf_space.py assembles.
FROM python:3.11-slim

# ffmpeg: decode MP3/OGG/M4A for BirdNET. libsndfile: WAV/FLAC. libgl/glib: OpenCV in SpeciesNet.
RUN apt-get update && apt-get install -y --no-install-recommends \
        ffmpeg libsndfile1 libgl1 libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

# Spaces run the container as user 1000
RUN useradd -m -u 1000 user
USER user
ENV HOME=/home/user \
    PATH=/home/user/.local/bin:$PATH \
    PYTHONUNBUFFERED=1 \
    TF_CPP_MIN_LOG_LEVEL=3
WORKDIR /home/user/app

# CPU build of PyTorch first (the default wheel would pull in GBs of CUDA libraries)
RUN pip install --no-cache-dir --user torch==2.6.0 torchvision==0.21.0 --index-url https://download.pytorch.org/whl/cpu
COPY --chown=user requirements.txt .
RUN pip install --no-cache-dir --user -r requirements.txt

# Download the SpeciesNet / MegaDetector weights at build time, so a cold start does not
# spend minutes downloading them
RUN python -c "from speciesnet import DEFAULT_MODEL, SpeciesNet; SpeciesNet(DEFAULT_MODEL)"

COPY --chown=user . .

EXPOSE 7860
CMD ["python", "-m", "uvicorn", "server.app:app", "--host", "0.0.0.0", "--port", "7860"]
