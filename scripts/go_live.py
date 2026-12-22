"""Put the analysis service on the internet from this laptop, and point the live site at it.

    ml\\.venv\\Scripts\\python scripts\\go_live.py            # service + tunnel + redeploy the site
    ml\\.venv\\Scripts\\python scripts\\go_live.py --no-deploy

1. starts the analysis service on 127.0.0.1:7860 (or reuses one already running)
2. opens a free Cloudflare quick tunnel to it (no account needed) and reads its https address
3. checks the public address answers, writes it into js/config.js as analysisUrl
4. redeploys the site to Vercel production, so ghostwatch-nilgiri.vercel.app uses it
5. keeps running; Ctrl-C stops the tunnel and the service it started

The quick-tunnel address changes every time, which is why step 3-4 run on each start.
While this window is closed the live site says analysis is offline; nothing else breaks.
"""
import argparse
import json
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PY = ROOT / 'ml' / '.venv' / 'Scripts' / 'python.exe'
CONFIG = ROOT / 'js' / 'config.js'
LOCAL = 'http://127.0.0.1:7860'
CLOUDFLARED = shutil.which('cloudflared') or r'C:\Program Files (x86)\cloudflared\cloudflared.exe'


def get_json(url, timeout=10):
    req = urllib.request.Request(url, headers={'User-Agent': 'canopy-go-live'})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode())


def health(base):
    try:
        return get_json(f'{base}/health')
    except Exception:
        return None


def wait_for(what, check, seconds):
    t0 = time.time()
    while time.time() - t0 < seconds:
        v = check()
        if v:
            return v
        time.sleep(2)
    sys.exit(f'gave up waiting for {what} after {seconds}s')


def set_analysis_url(url):
    text = CONFIG.read_text(encoding='utf-8')
    new, n = re.subn(r"analysisUrl:\s*'[^']*'", f"analysisUrl: '{url}'", text)
    if n != 1:
        sys.exit('could not find analysisUrl in js/config.js')
    CONFIG.write_text(new, encoding='utf-8')


def deploy():
    """Deploy a copy of the project without its git history, using the Vercel login on this laptop.

    Vercel otherwise refuses the deploy: the commits use GitHub's private noreply address, which it
    cannot match to the project owner. Git-ignored files are left out of the copy."""
    files = subprocess.run(['git', 'ls-files', '-co', '--exclude-standard', '-z'], cwd=ROOT,
                           capture_output=True, check=True).stdout.decode('utf-8').split('\0')
    with tempfile.TemporaryDirectory(prefix='canopy-deploy-', ignore_cleanup_errors=True) as tmp:
        for f in [*files, '.vercel/project.json']:   # project.json says which Vercel project this is
            if f and (ROOT / f).is_file():
                (Path(tmp) / f).parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(ROOT / f, Path(tmp) / f)
        if not (Path(tmp) / '.vercel' / 'project.json').exists():
            print('!! this folder is not linked to a Vercel project; run: vercel link')
            return False
        r = subprocess.run('vercel deploy --prod --yes', shell=True, cwd=tmp,
                           capture_output=True, text=True, encoding='utf-8', errors='replace')
    if r.returncode != 0:
        print(r.stdout[-1500:], r.stderr[-1500:])
    return r.returncode == 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--no-deploy', action='store_true', help='do not redeploy the site to Vercel')
    a = ap.parse_args()
    procs = []

    # 1. the service
    if health(LOCAL):
        print('analysis service already running on 7860; using it')
    else:
        print('starting the analysis service ...')
        procs.append(subprocess.Popen([str(PY), '-m', 'uvicorn', 'server.app:app', '--host', '127.0.0.1',
                                       '--port', '7860', '--log-level', 'warning'], cwd=ROOT))
        wait_for('the service', lambda: health(LOCAL), 120)
    print('  loading models ...')
    wait_for('the models', lambda: (health(LOCAL) or {}).get('ready'), 300)
    print('  ready')

    # 2. the tunnel
    if not Path(CLOUDFLARED).exists():
        sys.exit('cloudflared not found: winget install Cloudflare.cloudflared')
    print('opening the Cloudflare tunnel ...')
    tun = subprocess.Popen([CLOUDFLARED, 'tunnel', '--no-autoupdate', '--edge-ip-version', '4',
                            '--url', LOCAL], stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                           text=True, encoding='utf-8', errors='replace')
    procs.append(tun)
    found = {}

    def read_tunnel():
        for line in tun.stdout:
            m = re.search(r'https://[a-z0-9-]+\.trycloudflare\.com', line)
            if m and 'url' not in found:
                found['url'] = m.group(0)
            if re.search(r'\b(ERR|error)\b', line) and 'url' not in found:
                print('  cloudflared:', line.strip())
    threading.Thread(target=read_tunnel, daemon=True).start()
    url = wait_for('the tunnel address', lambda: found.get('url'), 60)
    print(f'  public address: {url}')
    wait_for('the public address to answer', lambda: (health(url) or {}).get('ready'), 90)
    print('  answering from the internet')

    # 3-4. point the live site at it
    set_analysis_url(url)
    print('js/config.js updated')
    if not a.no_deploy:
        print('redeploying https://ghostwatch-nilgiri.vercel.app ...')
        if deploy():
            print('  deployed')
        else:
            print('!! deploy failed: the live site still uses the previous address, so uploads there are offline.')
            print('   The tunnel is up. Fix the problem, then run this script again.')

    print('\nThe analysis service is running on this laptop.')
    print('Keep this window open. Press Ctrl-C to stop.\n')
    try:
        while all(p.poll() is None for p in procs):
            time.sleep(5)
        print('a process exited:', [(p.args[0] if isinstance(p.args, list) else p.args, p.returncode) for p in procs])
    except KeyboardInterrupt:
        pass
    finally:
        for p in reversed(procs):
            if p.poll() is None:
                p.terminate()
        print('stopped. The live site will report analysis as offline until you run this again.')


if __name__ == '__main__':
    main()
