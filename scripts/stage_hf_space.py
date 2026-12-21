"""Assemble the Hugging Face Space folder for the analysis service.

    ml\\.venv\\Scripts\\python scripts\\stage_hf_space.py
    ml\\.venv\\Scripts\\hf upload <user>/canopy-analysis build\\hf-space . --repo-type space

Copies only what the service needs: server/, the ml/ Python modules, any trained heads
in ml/models/ (never the embedding caches), and deploy/hf-space/ (Dockerfile, README,
requirements). Prints the list so you can see exactly what is published.
"""
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'build' / 'hf-space'
ML_FILES = ['engine.py', 'external.py', 'labels.py', 'embed.py', 'evidence.py', 'cluster.py']


def main():
    if OUT.exists():
        shutil.rmtree(OUT)
    (OUT / 'ml' / 'models').mkdir(parents=True)
    (OUT / 'server').mkdir()
    for f in (ROOT / 'deploy' / 'hf-space').iterdir():
        shutil.copy2(f, OUT / f.name)
    for f in ['__init__.py', 'app.py']:
        shutil.copy2(ROOT / 'server' / f, OUT / 'server' / f)
    for f in ML_FILES:
        shutil.copy2(ROOT / 'ml' / f, OUT / 'ml' / f)
    for f in (ROOT / 'ml' / 'models').glob('head_*'):
        shutil.copy2(f, OUT / 'ml' / 'models' / f.name)
    (OUT / 'ml' / 'models' / '.keep').write_text('')
    files = sorted(p.relative_to(OUT).as_posix() for p in OUT.rglob('*') if p.is_file())
    print(f'staged {len(files)} files in {OUT}:')
    for f in files:
        print('  ', f)


if __name__ == '__main__':
    main()
