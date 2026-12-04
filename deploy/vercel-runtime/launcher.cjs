// The Vercel function only provisions the workbench. Uploads and videos go directly to it.
const { createHash, randomBytes } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const path = require('node:path');

const root = '/vercel/sandbox/failureforge';
const cookieName = '__Host-ff-return';
const targets = new Set(['project', 'shelf', 'workspace', 'campaign']);
const checkReady = `import fcntl, json, pathlib, sys, time, urllib.request
root, revision, built, seconds = sys.argv[1:]
deadline = time.monotonic() + int(seconds)
while True:
    try:
        state = json.loads((pathlib.Path(root) / 'active.json').read_text())
        if state['revision'] == revision or state['built'] > int(built):
            with urllib.request.urlopen('http://127.0.0.1:8000/api/workspace/health', timeout=2) as r:
                if json.load(r).get('mode') == 'guest':
                    print(state['revision']); sys.exit(0)
    except (OSError, ValueError, KeyError): pass
    if not int(seconds):
        try:
            with (pathlib.Path(root) / 'boot.lock').open() as lock:
                fcntl.flock(lock, fcntl.LOCK_SH | fcntl.LOCK_NB)
        except BlockingIOError: sys.exit(3)
        except OSError: pass
    if int(seconds) > 0:
        try:
            status = json.loads((pathlib.Path(root) / (revision + '.progress')).read_text())
            if status.get('failed') or time.monotonic() >= deadline:
                print(status['stage']); sys.exit(2 if status.get('failed') else 1)
        except (OSError, ValueError, KeyError): pass
    if time.monotonic() >= deadline: sys.exit(1)
    time.sleep(1)`;

async function ready(sandbox, release, seconds) {
  const cmd = await sandbox.runCommand('python', ['-c', checkReady, root, release.hash, String(release.built), String(seconds)]);
  const result = (await cmd.stdout()).trim();
  if (cmd.exitCode === 0 && /^[0-9a-f]{64}$/.test(result)) return {revision:result};
  const stage = ['release','python','graphics','solvers','server'].includes(result) ? result : 'release';
  return {stage, failed:cmd.exitCode === 2, installing:cmd.exitCode === 3};
}

async function ensureWorkbench(sandbox, release, origin) {
  const running = await ready(sandbox, release, 0);
  if (running.revision) return running;
  if (running.installing) return ready(sandbox, release, 25);
  const archive = `${root}/packages/${release.hash}.tar.gz`;
  const boot = `${root}/packages/${release.hash}.py`;
  // Concurrent launches can share a cold start. Publish complete files by atomic rename.
  const nonce = randomBytes(12).toString('hex');
  const directory = await sandbox.runCommand('mkdir', ['-p', `${root}/packages`]);
  if (directory.exitCode !== 0) throw new Error('Could not prepare the package directory');
  await sandbox.writeFiles([
    { path: `${archive}.${nonce}`, content: await readFile(path.join(__dirname, 'workbench.tar.gz')) },
    { path: `${boot}.${nonce}`, content: await readFile(path.join(__dirname, 'boot.py')) },
  ]);
  const publish = await sandbox.runCommand('python', ['-c', 'import os,sys; a,b,n=sys.argv[1:]; os.replace(a+"."+n,a); os.replace(b+"."+n,b)', archive, boot, nonce]);
  if (publish.exitCode !== 0) throw new Error('Could not install release files');
  await sandbox.runCommand({cmd:'python', args:[boot, archive, String(release.built), origin], detached:true});
  return ready(sandbox, release, 25);
}

async function mint(sandbox, revision, identity, start, origin) {
  // Only the one-way workspace identifier crosses the trusted command API. The browser secret stays here.
  const owner = createHash('sha256').update('failureforge-visitor-v1\0').update(Buffer.from(identity, 'hex')).digest('hex');
  const done = await sandbox.runCommand({cmd:`${root}/env-sqlite313/bin/python`,
    args:['-m', 'failureforge.hosted_ticket', '--owner-digest', owner, '--start', start, '--origin', origin],
    env:{PYTHONPATH:`${root}/releases/${revision}/src`, FAILUREFORGE_DATA_DIR:`${root}/data`}});
  if (done.exitCode !== 0) throw new Error('Workspace admission unavailable');
  const {ticket} = JSON.parse(await done.stdout());
  if (!/^[0-9a-f]{64}$/.test(ticket)) throw new Error('Invalid admission response');
  return ticket;
}

module.exports = async function launch(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Vercel-CDN-Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json');
  const reply = (status, data) => { res.statusCode = status; res.end(JSON.stringify(data)); };
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return reply(405, {detail:'Start from the workbench launch page.'}); }
  const origin = req.headers.origin;
  if (!req.headers.host || origin !== `https://${req.headers.host}` || req.headers['x-failureforge-launch'] !== '1') {
    return reply(403, {detail:'Open the workbench from this site.'});
  }
  const start = new URL(req.url, origin).searchParams.get('start') || 'workspace';
  if (!targets.has(start)) return reply(400, {detail:'Unknown workbench entry point.'});
  const cookie = (req.headers.cookie || '').split(';').map(value => value.trim()).find(value => value.startsWith(cookieName + '='));
  let identity = cookie?.slice(cookieName.length + 1);
  if (!/^[0-9a-f]{64}$/.test(identity || '')) identity = randomBytes(32).toString('hex');
  res.setHeader('Set-Cookie', `${cookieName}=${identity}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=2592000`);
  let stage = 'compute';
  try {
    const { Sandbox } = require('@vercel/sandbox');
    const release = JSON.parse(await readFile(path.join(__dirname, 'release.json'), 'utf8'));
    // Project-local names isolate production data from preview builds.
    const name = process.env.VERCEL_ENV === 'production' ? 'failureforge-workbench-py313' : `failureforge-py313-${release.hash.slice(0, 12)}`;
    // A named sandbox keeps its initial image on resume. Pin the image containing the tested native stack.
    const sandbox = await Sandbox.getOrCreate({name, resume:true, persistent:true, image:'vercel/sandbox/python:al-3.13.1',
      ports:[8000], resources:{vcpus:2}, timeout:45 * 60_000, snapshotExpiration:7 * 86400_000, keepLastSnapshots:{count:1}});
    const endpoint = new URL(sandbox.domain(8000));
    if (endpoint.protocol !== 'https:') throw new Error('Workspace needs HTTPS');
    stage = 'runtime';
    const startup = await ensureWorkbench(sandbox, release, endpoint.origin);
    if (!startup.revision) {
      if (startup.failed) console.error('Workbench installation failed', startup.stage);
      return reply(startup.failed ? 503 : 202, {stage:startup.stage,
        detail:startup.failed ? 'The workspace could not finish setup. Retry or run an instant test.' : 'The workbench is starting.'});
    }
    stage = 'session';
    const ticket = await mint(sandbox, startup.revision, identity, start, origin);
    return reply(200, {action:new URL('/api/workspace/enter', endpoint).href, ticket});
  } catch (error) {
    // SDK error messages may contain request metadata. Emit only the class and HTTP status.
    const status = error.response?.status || error.status || error.statusCode;
    console.error('Workbench launch failed', stage, error.name, status || 'unknown');
    return reply(503, {stage, upstreamStatus: Number.isInteger(status) ? status : undefined,
      detail:'Hosted compute is unavailable. Retry the full workbench or run a test in this browser.'});
  }
};
