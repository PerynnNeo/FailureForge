import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

test('concurrent bootstraps share one guest, then verify that its cookie was accepted', async () => {
  const { startHostedSession } = await import('./hostedSession.ts?shared');
  const methods = [];
  globalThis.fetch = async (path, options) => {
    assert.equal(path, '/api/workspace/session');
    assert.equal(options.credentials, 'same-origin');
    methods.push(options.method ?? 'GET');
    return Response.json({ active: true });
  };
  await Promise.all([startHostedSession(), startHostedSession()]);
  await startHostedSession();
  assert.deepEqual(methods, ['POST', 'GET']);
});

test('a refused session or blocked cookie keeps projects closed and permits an explicit retry', async () => {
  const { startHostedSession } = await import('./hostedSession.ts?retry');
  globalThis.fetch = async () => new Response(null, {status: 503});
  await assert.rejects(startHostedSession, /capacity/);
  globalThis.fetch = async () => Response.json({active: false});
  await assert.rejects(startHostedSession, /cookies/);
  globalThis.fetch = async () => Response.json({active: true});
  await startHostedSession();
});
