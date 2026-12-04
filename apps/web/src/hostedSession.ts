export const hostedGuest = typeof document !== 'undefined' &&
  document.querySelector('meta[name="failureforge-hosted-workspace"]')?.getAttribute('content') === 'guest';

let session: Promise<void> | undefined;

async function openSession() {
  const path = '/api/workspace/session';
  const options = { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(20000) } as const;
  const opened = await fetch(path, { ...options, method: 'POST' });
  if (!opened.ok) {
    if (opened.status === 401) throw new Error('Open the full workbench from the FailureForge website to renew your workspace access.');
    if (opened.status === 429 || opened.status === 503) throw new Error('The simulation host is at capacity. Please try again shortly.');
    throw new Error('The simulation host could not open your workspace. Please try again.');
  }
  // Check that the browser actually stored the HttpOnly cookie before allowing writes.
  const check = await fetch(path, options);
  if (!check.ok || (await check.json()).active !== true) {
    throw new Error('Allow cookies for this site, then retry to open your workspace.');
  }
}

export function startHostedSession(): Promise<void> {
  if (!session) {
    // Serialize first visits in different tabs so both retain the same workspace.
    const start = typeof navigator !== 'undefined' && navigator.locks ?
      navigator.locks.request('failureforge-open-workspace', openSession) : openSession();
    session = start.catch(error => { session = undefined; throw error; });
  }
  return session;
}
