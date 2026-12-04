"""Package the full CPU workbench behind an on-demand Vercel Sandbox launcher."""
import gzip
import hashlib
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import tarfile
import time


def package(root, output, scratch, npm):
    runtime = root / 'deploy/vercel-runtime'
    func = output / 'functions/workspace-launch.func'
    func.mkdir(parents=True)
    full_web = scratch / 'full-web'
    subprocess.run([npm, 'run', 'build', '--', '--outDir', str(full_web)], cwd=root / 'apps/web',
                   env={**os.environ, 'VITE_FAILUREFORGE_PUBLIC_DEMO':'0'}, check=True)
    inputs = [(root / filename, filename) for filename in ('LICENSE', 'THIRD_PARTY_NOTICES.md', 'environment-app-lock.txt')]
    for file in sorted((root / 'src/failureforge').rglob('*')):
        if file.is_file() and (file.suffix == '.py' or ('visual_models' in file.parts and file.suffix in {'.json', '.stl', '.txt'})):
            inputs.append((file, file.relative_to(root).as_posix()))
    for file in sorted(full_web.rglob('*')):
        if file.is_file():
            inputs.append((file, 'apps/web/dist/' + file.relative_to(full_web).as_posix()))
    # Include the bootstrap in the release identity so changes trigger an upgrade.
    inputs.append((runtime / 'boot.py', 'deploy/boot.py'))
    archive = func / 'workbench.tar.gz'
    with archive.open('wb') as out, gzip.GzipFile(fileobj=out, mode='wb', mtime=0) as gz, tarfile.open(fileobj=gz, mode='w') as tar:
        for file, name in inputs:
            content = file.read_bytes()
            info = tarfile.TarInfo(name); info.size = len(content); info.mode = 0o644
            tar.addfile(info, io.BytesIO(content))
    revision = hashlib.sha256(archive.read_bytes()).hexdigest()
    (func / 'release.json').write_text(json.dumps({'hash':revision, 'built':int(time.time())}), encoding='utf-8')
    # Vercel's Lambda loader disables require(ESM). Bundle the SDK and its ESM-only transitive imports.
    builder = scratch / 'launcher-build'
    builder.mkdir()
    for name in ('launcher.cjs', 'package.json', 'package-lock.json'):
        shutil.copy2(runtime / name, builder / name)
    subprocess.run([npm, 'ci', '--include=dev', '--no-audit', '--no-fund'], cwd=builder, check=True)
    subprocess.run(['node', '-e', "require('esbuild').buildSync({entryPoints:['launcher.cjs'],outfile:process.argv[1],"
                    "platform:'node',format:'cjs',bundle:true,target:'node22',logLevel:'warning'})", str(func / 'index.js')],
                   cwd=builder, check=True)
    shutil.copy2(runtime / 'boot.py', func / 'boot.py')
    (func / '.vc-config.json').write_text(json.dumps({'runtime':'nodejs22.x', 'handler':'index.js',
            'launcherType':'Nodejs', 'maxDuration':300, 'shouldAddHelpers':True}), encoding='utf-8')
    page = output / 'static/live/index.html'
    page.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(runtime / 'launch.html', page)
    return [{'src':'^/live/launch$', 'dest':'/workspace-launch'},
            {'src':'^/live/?$', 'methods':['GET','HEAD'], 'dest':'/live/index.html'}]
