// Sign-in emails (hub/auth-mail.ts): WorkOS's events for an email code, a verification, a password reset and an
// invitation become one email each through Cloudflare Email Service, read from WorkOS with the Hub's key; a send that
// fails answers 500 so WorkOS tries again, and other events send nothing. Against the Worker in this process, with
// stand-ins for WorkOS and the EMAIL binding.
import { test, after } from 'node:test';
import http from 'node:http';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import type { Env } from '../hub/worker.ts';
import { d1, r2, serve } from '../hub/local.ts';
import { codeMail, langOf } from '../hub/auth-mail.ts';
import { session } from '../hub/space.ts';

const later = new Date(Date.now() + 10 * 60_000).toISOString();
const objects: Record<string, unknown> = {
  '/user_management/magic_auth/ma_1': {
    id: 'ma_1',
    email: 'ana@example.com',
    user_id: 'user_ana',
    code: '123456',
    expires_at: later,
  },
  '/user_management/magic_auth/ma_new': {
    id: 'ma_new',
    email: 'new@example.com',
    user_id: null,
    code: '654321',
    expires_at: later,
  },
  '/user_management/email_verification/ev_1': {
    id: 'ev_1',
    email: 'ana@example.com',
    user_id: 'user_ana',
    code: '111222',
    expires_at: later,
  },
  '/user_management/password_reset/pr_1': {
    id: 'pr_1',
    email: 'bo@example.com',
    user_id: 'user_bo',
    password_reset_url: 'https://auth.example.com/reset-password?token=t0k',
    expires_at: later,
  },
  '/user_management/invitations/inv_1': {
    id: 'inv_1',
    email: 'cy@example.com',
    state: 'pending',
    accept_invitation_url: 'https://auth.example.com/invite?invitation_token=abc',
    organization_id: 'org_1',
    inviter_user_id: 'user_ana',
  },
  '/user_management/invitations/inv_done': {
    id: 'inv_done',
    email: 'cy@example.com',
    state: 'accepted',
    accept_invitation_url: 'x',
  },
  '/user_management/users/user_ana': {
    id: 'user_ana',
    first_name: 'Ana',
    last_name: 'B',
    email: 'ana@example.com',
    locale: 'zh-CN',
  },
  '/user_management/users/user_bo': {
    id: 'user_bo',
    first_name: 'Bo',
    email: 'bo@example.com',
    locale: 'en-US',
  },
  '/organizations/org_1': { id: 'org_1', name: 'Studio Nine' },
};
const asked: string[] = [];
/** Ana's WorkOS sessions: the sign-in page remembers her in two browsers; one ended long ago. */
const sessions = [
  { id: 'session_a', status: 'active' },
  { id: 'session_b', status: 'active' },
  { id: 'session_old', status: 'revoked' },
];
const revoked: string[] = [];
const workos = http.createServer((req, res) => {
  const u = new URL(req.url!, 'http://x');
  asked.push(`${req.headers.authorization} ${u.pathname}`);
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
  if (objects[u.pathname]) return send(objects[u.pathname]);
  send({ message: 'not found' }, 404);
});
await new Promise<void>((r) => workos.listen(0, '127.0.0.1', r));
after(() => workos.close());

type Sent = Parameters<NonNullable<Env['EMAIL']>['send']>[0];
const sent: Sent[] = [];
let failing = false;
const env: Env = {
  DB: d1(),
  BLOBS: r2(),
  WORKOS_API_KEY: 'sk_test',
  WORKOS_WEBHOOK_SECRET: 'whsec',
  WORKOS_API: `http://127.0.0.1:${(workos.address() as { port: number }).port}`,
  AUTH_MAIL_FROM: 'MOGA <account@trymoga.app>',
  EMAIL: {
    async send(m) {
      if (failing)
        throw Object.assign(new Error('try later'), {
          code: 'E_EMAIL_SENDING_NOT_READY',
        });
      sent.push(m);
      return { messageId: `m${sent.length}` };
    },
  },
};
const { server, url } = await serve(env);
after(() => server.close());

function event(name: string, id: string) {
  const body = JSON.stringify({
    id: `event_${id}`,
    event: name,
    data: { id, object: name.split('.')[0] },
  });
  const t = String(Date.now());
  const v1 = createHmac('sha256', 'whsec').update(`${t}.${body}`).digest('hex');
  return fetch(`${url}/v1/workos/events`, {
    method: 'POST',
    headers: { 'workos-signature': `t=${t}, v1=${v1}` },
    body,
  }).then((r) => r.status);
}

test('an email code goes to its address in the person’s language, from MOGA on trymoga.app', async () => {
  assert.equal(await event('magic_auth.created', 'ma_1'), 200);
  const m = sent.at(-1)!;
  assert.equal(m.to, 'ana@example.com');
  assert.deepEqual(m.from, { name: 'MOGA', email: 'account@trymoga.app' });
  assert.match(m.subject, /^MOGA 登录验证码：123456$/);
  assert.match(m.text, /123456/);
  assert.match(m.html, /123456/);
  assert.doesNotMatch(m.text, /sign-in code/, 'Chinese only for a zh locale');
  assert.ok(
    asked.every((a) => a.startsWith('Bearer sk_test')),
    'read with the Hub’s key',
  );
});

test('someone with no account yet gets both languages', async () => {
  assert.equal(await event('magic_auth.created', 'ma_new'), 200);
  const m = sent.at(-1)!;
  assert.equal(m.to, 'new@example.com');
  assert.match(m.subject, /验证码：654321 \/ Your MOGA sign-in code: 654321/);
});

test('a verification code, a password reset and an invitation each become their email', async () => {
  assert.equal(await event('email_verification.created', 'ev_1'), 200);
  assert.match(sent.at(-1)!.subject, /验证你的 MOGA 邮箱：111222/);
  assert.equal(await event('password_reset.created', 'pr_1'), 200);
  const reset = sent.at(-1)!;
  assert.equal(reset.to, 'bo@example.com');
  assert.equal(reset.subject, 'Reset your MOGA password');
  assert.match(reset.html, /href="https:\/\/auth\.example\.com\/reset-password\?token=t0k"/);
  assert.equal(await event('invitation.created', 'inv_1'), 200);
  const inv = sent.at(-1)!;
  assert.equal(inv.to, 'cy@example.com');
  assert.match(inv.subject, /Studio Nine/);
  assert.match(inv.text, /Ana B invited you to join Studio Nine on MOGA/);
  assert.match(inv.html, /invitation_token=abc/);
});

test('an accepted invitation and other events send nothing', async () => {
  const before = sent.length;
  assert.equal(await event('invitation.resent', 'inv_done'), 200);
  assert.equal(await event('user.created', 'user_ana'), 200);
  assert.equal(sent.length, before);
});

test('a send that fails answers 500, so WorkOS sends the event again', async () => {
  failing = true;
  assert.equal(await event('magic_auth.created', 'ma_1'), 500);
  failing = false;
  assert.equal(await event('magic_auth.created', 'ma_1'), 200);
});

test('a locale picks one language; none picks both', () => {
  assert.equal(langOf('zh-TW'), 'zh');
  assert.equal(langOf('en-GB'), 'en');
  assert.equal(langOf('ja'), 'en');
  assert.equal(langOf(null), 'both');
  const m = codeMail('000111', undefined, 'en');
  assert.match(m.text, /works for 10 minutes/);
  assert.doesNotMatch(m.html, /<script/);
});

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
