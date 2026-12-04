"""Install the pinned CPU workbench and supervise it inside a persistent Linux Sandbox."""
import argparse
import ctypes.util
import fcntl
import hashlib
import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
import sys
import tarfile
import time
import urllib.request


HOME = Path('/vercel/sandbox/failureforge')
ENV = HOME / 'env-sqlite313'
PORT = 8000


def healthy():
    try:
        with urllib.request.urlopen(f'http://127.0.0.1:{PORT}/api/workspace/health', timeout=2) as response:
            return json.load(response).get('mode') == 'guest'
    except (OSError, ValueError):
        return False


def current():
    try:
        return json.loads((HOME / 'active.json').read_text())
    except (OSError, ValueError):
        return {}


def progress(revision, stage, failed=False):
    progress_file = HOME / f'{revision}.progress'
    temp = progress_file.with_suffix('.tmp')
    temp.write_text(json.dumps({'stage': stage, 'failed': failed}))
    temp.replace(progress_file)


def database_python(uv):
    probe = ['-c', 'import sqlite3; assert sqlite3.connect(":memory:").execute("select 1").fetchone() == (1,)']
    if subprocess.run([sys.executable, *probe], stderr=subprocess.DEVNULL).returncode == 0:
        return sys.executable
    # The provider's minimal CPython omits _sqlite3. Use a complete CPython build for all solver subprocesses.
    if not uv:
        raise RuntimeError('The managed interpreter lacks SQLite and uv is unavailable')
    subprocess.run([uv, 'python', 'install', '3.13.11'], check=True)
    python = subprocess.check_output([uv, 'python', 'find', '--managed-python', '3.13.11'], text=True).strip()
    subprocess.run([python, *probe], check=True)
    return python


def install(archive, revision):
    release = HOME / 'releases' / revision
    if not (release / '.installed').is_file():
        if hashlib.sha256(archive.read_bytes()).hexdigest() != revision:
            raise ValueError('Workbench release checksum mismatch')
        release.mkdir(parents=True, exist_ok=True)
        with tarfile.open(archive, 'r:gz') as package:
            package.extractall(release, filter='data')
        progress(revision, 'python')
        env = ENV
        uv = shutil.which('uv')
        if not (env / 'bin/python').is_file():
            python = database_python(uv)
            # Managed interpreters can omit ensurepip. The image supplies uv/pip for installing wheels.
            create = ([uv, 'venv', '--python', python, str(env)] if uv else
                      [python, '-m', 'venv', '--without-pip', str(env)])
            subprocess.run(create, check=True)
        if not ctypes.util.find_library('OSMesa'):
            progress(revision, 'graphics')
            subprocess.run(['sudo', '-n', 'dnf', 'install', '-y', 'mesa-libOSMesa'], check=True)
        # The shared venv holds pinned wheels only. PYTHONPATH chooses the release per server process.
        progress(revision, 'solvers')
        installer = ([uv, 'pip', 'install', '--python', str(env / 'bin/python')] if uv else
                     [sys.executable, '-m', 'pip', '--disable-pip-version-check', '--python', str(env / 'bin/python'), 'install'])
        subprocess.run([*installer,
                        '--only-binary=:all:', '-c', str(release / 'environment-app-lock.txt'),
                        'fastapi', 'pydantic', 'uvicorn', 'numpy', 'scipy', 'mujoco==3.8.1', 'imageio-ffmpeg==0.6.0'], check=True)
        encoder = subprocess.check_output([str(env / 'bin/python'), '-c',
                    'import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())'], text=True).strip()
        ffmpeg = env / 'bin/ffmpeg'
        if not ffmpeg.exists():
            ffmpeg.symlink_to(encoder)
        subprocess.run([str(env / 'bin/python'), '-c', 'import sqlite3, failureforge.hosted'],
                       env={**os.environ, 'PYTHONPATH':str(release / 'src')}, check=True)
        (release / '.installed').touch()
    return release


def run(args):
    HOME.mkdir(parents=True, exist_ok=True)
    revision = args.archive.name.removesuffix('.tar.gz')
    child = None
    with (HOME / 'boot.lock').open('a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return  # Another request already started the shared runtime.
        state = current()
        if healthy() and (state.get('revision') == revision or state.get('built', 0) > args.built):
            return
        progress(revision, 'release')
        release = install(args.archive, revision)
        if healthy():
            pid = state.get('pid')
            # Signal only the server launched by this supervisor.
            if not isinstance(pid, int) or b'failureforge.hosted:create_hosted_app' not in Path(f'/proc/{pid}/cmdline').read_bytes().split(b'\0'):
                raise RuntimeError('The workspace port is already in use')
            os.kill(pid, signal.SIGTERM)
            for _ in range(200):
                if not Path(f'/proc/{pid}').exists():
                    break
                time.sleep(0.1)
            else:
                raise RuntimeError('The previous workbench is still finishing requests')
        env = {**os.environ, 'PATH': str(ENV / 'bin') + ':' + os.environ['PATH'],
               'PYTHONPATH': str(release / 'src'), 'FAILUREFORGE_DATA_DIR': str(HOME / 'data'),
               'FAILUREFORGE_GUEST_TICKET_ONLY': '1', 'FAILUREFORGE_ORIGINS': args.origin,
               'MUJOCO_GL': 'osmesa', 'OPENBLAS_NUM_THREADS': '1', 'OMP_NUM_THREADS': '1'}
        command = [str(ENV / 'bin/python'), '-m', 'uvicorn', '--factory', 'failureforge.hosted:create_hosted_app',
                   '--host', '0.0.0.0', '--port', str(PORT), '--no-access-log']
        progress(revision, 'server')
        child = subprocess.Popen(command, cwd=release, env=env)
        for _ in range(120):
            if healthy():
                break
            if child.poll() is not None:
                raise RuntimeError('The workspace server exited during startup')
            time.sleep(0.5)
        else:
            child.terminate()
            raise RuntimeError('The workspace health check timed out')
        record = HOME / 'active.tmp'
        record.write_text(json.dumps({'revision': revision, 'pid': child.pid, 'built': args.built}))
        record.replace(HOME / 'active.json')
        progress(revision, 'ready')
    # Keep the detached SDK command attached to its server across function invocations.
    child.wait()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('archive', type=Path)
    parser.add_argument('built', type=int)
    parser.add_argument('origin')
    args = parser.parse_args()
    try:
        run(args)
    except Exception:
        revision = args.archive.name.removesuffix('.tar.gz')
        marker = HOME / f'{revision}.progress'
        if marker.exists():
            progress(revision, json.loads(marker.read_text())['stage'], failed=True)
        raise
