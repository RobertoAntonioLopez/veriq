import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { auth, signedCookie } from '../helpers/session.js';
import { createApp } from '../../src/app.js';

async function startApp(t, database, config = auth) {
  const app = createApp({ database, auth: config, logger: { error() {} } });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
    server.closeAllConnections();
  }));
  return `http://127.0.0.1:${server.address().port}`;
}

test('health responds without a database', async (t) => {
  const url = await startApp(t);
  const response = await fetch(`${url}/api/health`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-powered-by'), null);
  assert.deepEqual(await response.json(), { data: { status: 'ok', name: 'VeriQ' } });
});

test('readiness checks the database', async (t) => {
  const queries = [];
  const url = await startApp(t, { async query(sql) { queries.push(sql); } });
  const response = await fetch(`${url}/api/ready`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { data: { status: 'ready' } });
  assert.deepEqual(queries, ['SELECT 1']);
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

for (const [name, database] of [
  ['missing', null],
  ['failing', { async query() { throw new Error('secret connection details'); } }],
]) {
  test(`readiness returns 503 for ${name} database without leaking details`, async (t) => {
    const url = await startApp(t, database);
    const response = await fetch(`${url}/api/ready`);
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: {
      code: 'DATABASE_UNAVAILABLE', message: 'La base de datos no está disponible.',
    } });
  });
}

test('unknown route returns JSON 404', async (t) => {
  const url = await startApp(t);
  const response = await fetch(`${url}/api/missing`);
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error.code, 'NOT_FOUND');
});

test('malformed JSON returns 400', async (t) => {
  const url = await startApp(t);
  const response = await fetch(`${url}/api/missing`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{',
  });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, 'INVALID_JSON');
});

test('oversized JSON returns 413', async (t) => {
  const url = await startApp(t);
  const response = await fetch(`${url}/api/missing`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: 'a'.repeat(66000) }),
  });
  assert.equal(response.status, 413);
  assert.equal((await response.json()).error.code, 'PAYLOAD_TOO_LARGE');
});

test('case endpoints return 503 without database configuration', async (t) => {
  const url = await startApp(t);
  const response = await fetch(`${url}/api/test-cases`, { headers: { Cookie: await signedCookie() } });
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error.code, 'DATABASE_UNAVAILABLE');
});

test('unexpected repository failures return a generic 500', async (t) => {
  const url = await startApp(t, { async query() { throw new Error('secret SQL details'); } });
  const response = await fetch(`${url}/api/test-cases`, { headers: { Cookie: await signedCookie() } });
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { error: {
    code: 'INTERNAL_ERROR', message: 'Ocurrió un error inesperado.',
  } });
});

test('web interface and assets are served without exposing project files', async (t) => {
  const url = await startApp(t);
  const page = await fetch(url);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /<html lang="es">/);
  assert.match(html, /VeriQ/);
  for (const path of ['/css/styles.css', '/js/app.js', '/js/forms.js', '/js/api.js']) {
    assert.equal((await fetch(url + path)).status, 200, path);
  }
  for (const path of ['/.env', '/package.json', '/database/schema.sql', '/src/app.js']) {
    assert.equal((await fetch(url + path)).status, 404, path);
  }
});

test('all workspace resources reject anonymous reads and writes before querying PostgreSQL', async (t) => {
  const url = await startApp(t, { async query() { assert.fail('Unexpected database query'); } });
  for (const resource of ['dashboard', 'test-cases', 'test-runs', 'bugs']) {
    for (const method of ['GET', 'POST', 'PATCH', 'DELETE']) {
      const response = await fetch(`${url}/api/${resource}`, { method });
      assert.equal(response.status, 401, `${method} ${resource}`);
      assert.equal(response.headers.get('cache-control'), 'no-store');
    }
  }
});

test('expired and incorrectly signed JWTs are rejected', async (t) => {
  const url = await startApp(t, { async query() { assert.fail('Unexpected database query'); } });
  for (const cookie of [await signedCookie({ expired: true }), await signedCookie({ secret: 'a'.repeat(64) })]) {
    assert.equal((await fetch(`${url}/api/dashboard`, { headers: { Cookie: cookie } })).status, 401);
  }
});

test('writes require the same-origin request header even with a valid cookie', async (t) => {
  const url = await startApp(t);
  const response = await fetch(`${url}/api/test-cases/1`, {
    method: 'DELETE', headers: { Cookie: await signedCookie() },
  });
  assert.equal(response.status, 403);
});

test('private routes fail closed when the signing secret is missing', async (t) => {
  const url = await startApp(t, null, {});
  assert.equal((await fetch(`${url}/api/dashboard`)).status, 503);
  assert.equal((await fetch(`${url}/api/health`)).status, 200);
});

test('credential requests can be throttled before database access', async (t) => {
  const url = await startApp(t, { async query() { assert.fail('Unexpected database query'); } }, {
    ...auth, allowAttempt: async () => false,
  });
  for (const action of ['login', 'register']) {
    const response = await fetch(`${url}/api/auth/${action}`, {
      method: 'POST', headers: { 'X-VeriQ-Request': '1' },
    });
    assert.equal(response.status, 429);
    assert.equal(response.headers.get('retry-after'), '60');
  }
});
