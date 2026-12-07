// The web version signing itself in (hub_sign_in redirect_uri): the Hub sends the browser to WorkOS's sign-in page with
// a PKCE challenge, and the code it comes back with, with its verifier, is a session. Against the Worker in this
// process and a stand-in for WorkOS (hub/local.ts).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { d1, fakeWorkos, r2, serve } from '../hub/local.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

const bo: { id: string; email: string; first_name: string; profile_picture_url?: string } = { id: 'user_bo', email: 'bo@example.com', first_name: 'Bo' };
const workos = await fakeWorkos(bo);
after(() => workos.server.close());
process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
delete process.env.MOGA_HUB_TOKEN;
const { server, url: base } = await serve({ DB: d1(), BLOBS: r2(), WORKOS_CLIENT_ID: 'client_test', WORKOS_API: workos.url });
process.env.MOGA_HUB_URL = base;
after(() => server.close());
const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, ctx);

test('a browser signs itself in: the sign-in page with a PKCE challenge, then its code and verifier', async () => {
  const s = await run('hub_sign_in', { redirect_uri: 'https://app.trymoga.app/', state: 'st-1' });
  const r = await fetch(s.url, { redirect: 'manual' });
  assert.equal(r.status, 302);
  const to = new URL(r.headers.get('location')!);
  assert.equal(to.pathname, '/user_management/authorize');
  assert.equal(to.searchParams.get('client_id'), 'client_test');
  assert.equal(to.searchParams.get('redirect_uri'), 'https://app.trymoga.app/');
  assert.equal(to.searchParams.get('response_type'), 'code');
  assert.equal(to.searchParams.get('state'), 'st-1');
  assert.equal(to.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(to.searchParams.get('code_challenge'), crypto.createHash('sha256').update(s.code_verifier).digest('base64url'));
  // the sign-in page comes back with ?code and the state: signed in at once
  const back = new URL((await fetch(to, { redirect: 'manual' })).headers.get('location')!);
  assert.equal(back.origin + back.pathname, 'https://app.trymoga.app/');
  assert.equal(back.searchParams.get('state'), 'st-1');
  const code = back.searchParams.get('code')!;
  const done = await run('hub_sign_in_check', { code, code_verifier: s.code_verifier });
  assert.equal(done.user.id, 'user_bo');
  assert.equal((await run('hub_me')).user.id, 'user_bo');
  await assert.rejects(run('hub_sign_in_check', { code, code_verifier: s.code_verifier }), /not valid/, 'a code is good once');
  await assert.rejects(run('hub_sign_in_check', {}), /device_code is missing/);
  assert.equal((await fetch(`${base}/v1/auth/authorize?redirect_uri=https://x.example/`)).status, 400, 'a challenge is needed');
});

/** Signs in again through the browser's way, as whoever the stand-in for WorkOS is now. */
async function signIn() {
  const s = await run('hub_sign_in', { redirect_uri: 'https://app.trymoga.app/' });
  const to = (await fetch(s.url, { redirect: 'manual' })).headers.get('location')!;
  const code = new URL((await fetch(to, { redirect: 'manual' })).headers.get('location')!).searchParams.get('code')!;
  return (await run('hub_sign_in_check', { code, code_verifier: s.code_verifier })).user;
}

test("the picture from Google or GitHub is taken again at each sign-in (an old link stops answering), not one's own", async () => {
  bo.profile_picture_url = 'https://workoscdn.example/images/v1/old';
  await signIn();
  bo.profile_picture_url = 'https://workoscdn.example/images/v1/new';
  assert.equal((await signIn()).avatar, 'https://workoscdn.example/images/v1/new');
  // a name of their own stays too
  await run('hub_profile', { name: 'Bo B.' });
  assert.equal((await signIn()).name, 'Bo B.');
  // a picture of their own stays through the next sign-in
  fs.writeFileSync(path.join(ctx.project.dir, 'me.png'), Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'));
  await run('hub_profile', { avatar: 'me.png' });
  bo.profile_picture_url = 'https://workoscdn.example/images/v1/newer';
  assert.match((await signIn()).avatar, /\/v1\/avatars\/user_bo\?v=/);
});
