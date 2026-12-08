// Signing out of MOGA (POST /v1/auth/logout) also ends the person's WorkOS sessions (endBrowserSessions in
// hub/workos.ts), so WorkOS's sign-in page asks who is signing in next time instead of confirming the device code as
// whoever signed in on that browser last. Only a real session signs out; a made-up token ends nothing. Against the
// Worker in this process, with a stand-in for WorkOS.
import { test, after } from 'node:test';
import http from 'node:http';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { Env } from '../hub/worker.ts';
import { d1, r2, serve } from '../hub/local.ts';
import { session } from '../hub/space.ts';

/** Ana's WorkOS sessions: the sign-in page remembers her in two browsers; one ended long ago. */
const sessions = [
  { id: 'session_a', status: 'active' },
  { id: 'session_b', status: 'active' },
  { id: 'session_old', status: 'revoked' },
];
const revoked: string[] = [];
const workos = http.createServer((req, res) => {
  const u = new URL(req.url!, 'http://x');
  const send = (v: unknown, status = 200) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(v));
  if (u.pathname === '/user_management/organization_memberships') return send({ data: [] });
  if (u.pathname === '/user_management/users/user_ana/sessions') return send({ data: sessions });
  if (u.pathname === '/user_management/sessions/revoke') {
    let b = '';
    req.on('data', (c) => (b += c));
    req.on('end', () => {
      revoked.push(JSON.parse(b).session_id);
      send({});
    });
    return;
  }
  send({ message: 'not found' }, 404);
});
await new Promise<void>((r) => workos.listen(0, '127.0.0.1', r));
after(() => workos.close());

const env: Env = {
  DB: d1(),
  BLOBS: r2(),
  WORKOS_API_KEY: 'sk_test',
  WORKOS_API: `http://127.0.0.1:${(workos.address() as { port: number }).port}`,
};
const { server, url } = await serve(env);
after(() => server.close());

test('signing out of MOGA ends the browser’s WorkOS sign-in, so the next sign-in can be someone else; a made-up token ends nothing', async () => {
  const token = `mh_user_ana.${createHash('sha256').update('ana').digest('hex')}`;
  await env.DB.prepare(`INSERT INTO users (id, name, email, created_at, updated_at) VALUES ('user_ana', 'Ana', 'ana@example.com', '', '')`).run();
  await session(env, 'user_ana', 'login', createHash('sha256').update(token).digest('hex'));
  const out = (t: string) => fetch(`${url}/v1/auth/logout`, { method: 'POST', headers: { authorization: `Bearer ${t}` } }).then((r) => r.status);
  assert.equal(await out(`mh_user_ana.${'0'.repeat(64)}`), 401);
  assert.deepEqual(revoked, [], 'not by someone who only knows her id');
  assert.equal(await out(token), 200);
  assert.deepEqual(revoked, ['session_a', 'session_b']);
});
