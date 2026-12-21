"""Create (or update) the Canopy analysis Space on Hugging Face and upload build/hf-space.

    ml\\.venv\\Scripts\\python scripts\\stage_hf_space.py
    ml\\.venv\\Scripts\\python scripts\\hf_deploy.py [--name canopy-analysis]

Uses the login saved by `hf auth login`. Forces IPv4 for this process only: on some
networks the IPv6 route to huggingface.co silently hangs, and Python (unlike browsers)
does not fall back to IPv4 by itself.
"""
import argparse
import socket
import sys
from pathlib import Path

_orig_getaddrinfo = socket.getaddrinfo


def _ipv4_only(host, port, family=0, *args, **kwargs):
    return _orig_getaddrinfo(host, port, socket.AF_INET, *args, **kwargs)


socket.getaddrinfo = _ipv4_only

from huggingface_hub import HfApi  # noqa: E402  (after the IPv4 patch)

ROOT = Path(__file__).resolve().parent.parent
STAGED = ROOT / 'build' / 'hf-space'


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--name', default='canopy-analysis')
    ap.add_argument('--check', action='store_true', help='only print who is logged in')
    a = ap.parse_args()

    api = HfApi()
    user = api.whoami()['name']
    print(f'logged in as {user}')
    if a.check:
        return
    if not (STAGED / 'Dockerfile').is_file():
        sys.exit('build/hf-space is missing: run scripts/stage_hf_space.py first')

    repo = f'{user}/{a.name}'
    api.create_repo(repo, repo_type='space', space_sdk='docker', exist_ok=True, private=False)
    print(f'space ready: https://huggingface.co/spaces/{repo}')
    info = api.upload_folder(folder_path=str(STAGED), repo_id=repo, repo_type='space',
                             commit_message='Deploy Canopy analysis service',
                             delete_patterns=['*.py', 'ml/models/*'])  # drop files removed locally
    print(f'uploaded: {info.commit_url if hasattr(info, "commit_url") else info}')
    sub = f'{user}-{a.name}'.lower().replace('_', '-').replace('.', '-')
    print(f'service URL (once built): https://{sub}.hf.space')


if __name__ == '__main__':
    main()
