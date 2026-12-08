import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dbTest, fixture } from '../helpers/database.js';

dbTest('registration, login, session and logout work with real PostgreSQL', async (t) => {
  const { pool, rawRequest, credentials, session, create } = await fixture(t);
  const { rows: [user] } = await pool.query('SELECT id, email, password_hash FROM users');
  assert.match(user.password_hash, /^pbkdf2-sha256\$600000\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
  assert.equal((await rawRequest('/auth/register', 'POST', { ...credentials, inviteCode: 'wrong' })).status, 403);
  assert.equal((await rawRequest('/auth/register', 'POST', { ...credentials, email: 'QA@example.com' })).status, 409);

  for (const invalid of [{ password: 'an incorrect password' }, { email: 'other@example.com' }]) {
    const response = await rawRequest('/auth/login', 'POST', { ...credentials, ...invalid });
    assert.equal(response.status, 401);
    assert.equal((await response.json()).error.code, 'LOGIN_FAILED');
    assert.equal(response.headers.get('set-cookie'), null);
  }

  const login = await rawRequest('/auth/login', 'POST', { ...credentials, email: ' QA@EXAMPLE.COM ' });
  assert.equal(login.status, 200);
  const cookie = login.headers.getSetCookie()[0];
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  assert.match(cookie, /Max-Age=3600/);
  assert.deepEqual(await login.json(), { data: { id: user.id, email: user.email } });
  const me = await rawRequest('/auth/me', 'GET', undefined, cookie.split(';')[0]);
  assert.deepEqual(await me.json(), { data: { id: user.id, email: user.email } });

  const record = await create();
  const secondAccount = await rawRequest('/auth/register', 'POST', { ...credentials, email: 'second@example.com' });
  assert.equal(secondAccount.status, 201);
  const secondSession = secondAccount.headers.getSetCookie()[0].split(';')[0];
  const shared = await rawRequest(`/test-cases/${record.id}`, 'GET', undefined, secondSession);
  assert.equal((await shared.json()).data.id, record.id);

  const logout = await rawRequest('/auth/logout', 'POST', undefined, session);
  assert.equal(logout.status, 204);
  assert.match(logout.headers.get('set-cookie'), /veriq_session=;/);
  assert.equal((await rawRequest('/auth/me')).status, 401);
});

dbTest('additive migration can be applied twice and preserves existing workspace records', async (t) => {
  const { pool, create } = await fixture(t);
  const record = await create();
  await pool.query('DROP TABLE users');
  const migration = await readFile(new URL('../../database/migrations/001_create_users.sql', import.meta.url), 'utf8');
  await pool.query(migration);
  await pool.query(migration);
  assert.equal((await pool.query('SELECT id FROM test_cases')).rows[0].id, record.id);
  assert.equal((await pool.query('SELECT count(*) FROM users')).rows[0].count, '0');
});
