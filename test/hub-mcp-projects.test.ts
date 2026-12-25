// An agent in Claude, ChatGPT or any MCP client signing in to MOGA Hub with OAuth and reading a person's cloud projects
// (hub/oauth.ts, hub/mcp-projects.ts, docs/decisions/sync.md#remote-mcp): discovery from a 401, dynamic registration,
// the sign-in through WorkOS with PKCE on both legs, and the tools reading the room's project. Against the Worker in
// this process and a stand-in for WorkOS (hub/local.ts).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { d1, fakeWorkos, r2, rooms, serve } from '../hub/local.ts';
import type { Env } from '../hub/base.ts';
import { useEngine } from '../hub/engine.ts';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { checkpoint } from '../ops/history.ts';
import { syncedNow } from '../ops/sync-kinds.ts';
import { parseFile } from '../core/sync-patch.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const workos = await fakeWorkos({ id: 'user_ana', email: 'ana@example.com', first_name: 'Ana' });
after(() => workos.server.close());

const sha = 'a'.repeat(64);
// what each room holds: set by the test once it knows the project's id
const held = new Map<string, unknown>();
const env = { DB: d1(), BLOBS: r2(), WORKOS_CLIENT_ID: 'client_test', WORKOS_API: workos.url, MCP_OAUTH_SECRET: 'test-secret' } as Env;
env.ROOMS = rooms((name) => held.get(name) ?? null, env) as never;
// the engine from its source, its projects on the disk in a folder of the test's (in the Worker: hub/.engine, in memory)
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-mcp-'));
process.env.MOGA_HOME = path.join(tmp, 'home');
process.env.MOGA_ENGINE_ROOT = path.join(tmp, 'calls');
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
useEngine(await import('../hub/engine/run.ts'));
const { server, url: base } = await serve(env);
after(() => server.close());

const TITLE = `export default (
  <Composition id="title" duration={3} fps={30} height={1920} width={1080}>
    <Rect id="bar" h={60} w={60} x={0} y={0} />
  </Composition>
);
`;
const b64u = (b: Buffer) => b.toString('base64url');
const REDIRECT = 'https://claude.ai/api/mcp/auth_callback';

async function rpc(token: string | null, method: string, params: Record<string, unknown> = {}, endpoint = '/mcp/projects') {
  const r = await fetch(`${base}${endpoint}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  return { status: r.status, headers: r.headers, body: (await r.json()) as any };
}
const tool = async (token: string, name: string, args: Record<string, unknown> = {}) => (await rpc(token, 'tools/call', { name, arguments: args })).body.result;

/** The whole sign-in as a client does it, from the 401 on: the token it ends with. */
async function signIn(clientId?: string, endpoint = '/mcp/projects'): Promise<string> {
  const first = await rpc(null, 'tools/call', { name: 'list_projects', arguments: {} }, endpoint);
  assert.equal(first.status, 401);
  const meta = /resource_metadata="([^"]+)"/.exec(first.headers.get('www-authenticate')!)![1]!;
  const resource = (await (await fetch(meta)).json()) as { resource: string; authorization_servers: string[] };
  assert.equal(resource.resource, base + endpoint);
  const as = (await (await fetch(`${resource.authorization_servers[0]}/.well-known/oauth-authorization-server`)).json()) as Record<string, string>;
  const id =
    clientId ??
    (
      (await (
        await fetch(as.registration_endpoint!, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ redirect_uris: [REDIRECT], client_name: 'Claude' }),
        })
      ).json()) as { client_id: string }
    ).client_id;
  const verifier = b64u(crypto.randomBytes(32));
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: id,
    redirect_uri: REDIRECT,
    code_challenge: b64u(crypto.createHash('sha256').update(verifier).digest()),
    code_challenge_method: 'S256',
    state: 'st-9',
    resource: resource.resource,
  });
  const toWorkos = (await fetch(`${as.authorization_endpoint}?${q}`, { redirect: 'manual' })).headers.get('location')!;
  assert.equal(new URL(toWorkos).searchParams.get('redirect_uri'), `${base}/oauth/callback`, 'WorkOS sends the person back to the Hub');
  const toHub = (await fetch(toWorkos, { redirect: 'manual' })).headers.get('location')!;
  const back = new URL((await fetch(toHub, { redirect: 'manual' })).headers.get('location')!);
  assert.equal(back.origin + back.pathname, REDIRECT);
  assert.equal(back.searchParams.get('state'), 'st-9');
  assert.equal(back.searchParams.get('iss'), base);
  const code = back.searchParams.get('code')!;
  const form = (v: string) => new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: v, client_id: id, redirect_uri: REDIRECT });
  const wrong = await fetch(as.token_endpoint!, { method: 'POST', body: form(b64u(crypto.randomBytes(32))) });
  assert.equal(wrong.status, 400, 'another verifier is refused');
  const t = (await (await fetch(as.token_endpoint!, { method: 'POST', body: form(verifier) })).json()) as { access_token: string; token_type: string };
  assert.equal(t.token_type, 'Bearer');
  return t.access_token;
}

test('without signing in, an agent sees every tool, runs the Hub tools, and is asked to sign in for a project', async () => {
  const init = await rpc(null, 'initialize', { protocolVersion: '2025-06-18' });
  assert.equal(init.status, 200);
  assert.equal(init.body.result.serverInfo.name, 'moga');
  const names = (await rpc(null, 'tools/list')).body.result.tools.map((t: { name: string }) => t.name);
  for (const n of ['list_projects', 'create_project', 'search_components', 'get_tokens']) assert.ok(names.includes(n), n);
  const hub = await rpc(null, 'tools/call', { name: 'search_components', arguments: { query: 'title' } });
  assert.equal(hub.status, 200);
  assert.ok(!hub.body.result.isError, JSON.stringify(hub.body));
  for (const name of ['list_projects', 'create_project', 'run']) {
    const r = await rpc(null, 'tools/call', { name, arguments: {} });
    assert.equal(r.status, 401, name);
    assert.match(r.headers.get('www-authenticate')!, /resource_metadata=/);
  }
  assert.equal((await rpc('not-a-token', 'tools/list')).status, 401, 'a token that signs no one in is refused, not ignored');
});

test('an agent signs in from a 401, registers, goes through WorkOS with PKCE, and reads its cloud projects', async () => {
  const token = await signIn();
  assert.match(token, /^mh_user_ana\./, 'the access token is a Hub session of the person');
  const init = await rpc(token, 'initialize', { protocolVersion: '2025-06-18' });
  assert.equal(init.body.result.serverInfo.name, 'moga');
  const tools = (await rpc(token, 'tools/list')).body.result.tools as { name: string; annotations: Record<string, boolean> }[];
  for (const t of tools.filter((t) =>
    ['list_projects', 'open_project', 'read_file', 'list_media', 'open_in_moga', 'get_composition', 'search_components'].includes(t.name),
  ))
    assert.ok(t.annotations.readOnlyHint === true && t.annotations.destructiveHint === false, `${t.name} says it only reads`);
  for (const t of tools.filter((t) => ['create_project', 'put_composition', 'run'].includes(t.name)))
    assert.equal(t.annotations.readOnlyHint, false, `${t.name} says it changes`);
  assert.ok(['list_projects', 'open_project', 'read_file', 'list_media', 'open_in_moga', 'search_components'].every((n) => tools.some((t) => t.name === n)));

  assert.match((await tool(token, 'list_projects')).content[0].text, /No cloud projects yet/);
  const made = (await (
    await fetch(`${base}/v1/projects`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: '{"name":"Teaser"}',
    })
  ).json()) as { id: string };
  // listed from its first save (docs/decisions/sync.md#create)
  const doc = new TextEncoder().encode('{"name":"Teaser"}');
  const h = `sha256-${crypto.createHash('sha256').update(doc).digest('hex')}`;
  const auth = { authorization: `Bearer ${token}` };
  await fetch(`${base}/v1/chunks/${h}`, { method: 'PUT', headers: auth, body: doc });
  const manifest = { format: 1, name: 'Teaser', files: { 'moga.json': { size: doc.length, sha256: h, chunks: [h] } } };
  assert.equal(
    (await fetch(`${base}/v1/projects/${made.id}/snapshots`, { method: 'POST', headers: auth, body: JSON.stringify({ manifest, base: null }) })).status,
    201,
  );
  held.set(made.id, {
    rev: 7,
    at: null,
    files: {
      'moga.json': { name: 'Teaser', lang: 'zh' },
      'compositions/main.json': { meta: { duration: 10, width: 1920, height: 1080, fps: 30 }, elements: [{ id: 'a' }, { id: 'b' }] },
      // a room holds a TSX file as its tree, or as its text when it does not read as one
      'compositions/title.tsx': parseFile('compositions/title.tsx', TITLE),
      'compositions/torn.tsx': 'export default (<Composition',
      'library/media.json': {
        coffee: { path: 'media/coffee.mp4', bytes: 1000, hash: sha, info: { use: 'footage' } },
        big: { path: 'media/big.mov', bytes: 9e9, hash: 'b'.repeat(64), upload: { device: 'MacBook', state: 'over-quota', need: 4e9 } },
      },
      'descriptions.json': { 'media:coffee': { text: 'a hand pours coffee', of: 'x', at: 't' } },
      'media/coffee.mp4': { $bytes: { size: 1000, sha256: sha, chunks: [sha] } },
    },
  });
  const list = (await tool(token, 'list_projects')).structuredContent.projects;
  assert.deepEqual(
    list.map((p: { id: string; name: string; space: string }) => [p.id, p.name, p.space]),
    [[made.id, 'Teaser', 'yours']],
  );
  const open = (await tool(token, 'open_project', { project: made.id })).structuredContent;
  assert.equal(open.rev, 7);
  assert.deepEqual(open.compositions, [
    { name: 'main', path: 'compositions/main.json', duration: 10, width: 1920, height: 1080, fps: 30, elements: 2 },
    { name: 'title', path: 'compositions/title.tsx', duration: 3, width: 1080, height: 1920, fps: 30, elements: 1 },
    { name: 'torn', path: 'compositions/torn.tsx' },
  ]);
  assert.equal((await tool(token, 'read_file', { project: made.id, path: 'compositions/title.tsx' })).content[0].text, TITLE, 'as written, not its tree');
  assert.deepEqual(
    open.files.map((f: { path: string }) => f.path),
    ['descriptions.json', 'library/media.json', 'moga.json'],
    'media bytes are listed as media, not files',
  );
  const media = (await tool(token, 'list_media', { project: made.id })).structuredContent.media;
  assert.equal(media.find((m: { id: string }) => m.id === 'coffee').bytes, 'in the cloud');
  assert.equal(media.find((m: { id: string }) => m.id === 'coffee').description, 'a hand pours coffee');
  assert.match(media.find((m: { id: string }) => m.id === 'big').bytes, /only on MacBook: the space is full \(4000 MB more needed\)/);
  assert.match((await tool(token, 'read_file', { project: made.id, path: 'compositions/main.json' })).content[0].text, /"duration": 10/);
  assert.match((await tool(token, 'read_file', { project: made.id, path: 'media/coffee.mp4' })).content[0].text, /is a media file/);
  assert.equal((await tool(token, 'read_file', { project: made.id, path: 'nope.json' })).isError, true);
  const open2 = (await tool(token, 'open_in_moga', { project: made.id, composition: 'main', t: 2.5 })).structuredContent;
  assert.equal(open2.web, `https://app.trymoga.app/?project=${made.id}&c=main&t=2.5`);
  assert.equal(open2.desktop, `moga://open?project=${made.id}&c=main&t=2.5`);
  assert.match((await tool(token, 'open_in_moga', { project: made.id, composition: 'title' })).structuredContent.web, /&c=title$/);
  assert.equal((await tool(token, 'open_in_moga', { project: made.id, composition: 'nope' })).isError, true);

  // someone else's project reads as none
  assert.match((await tool(token, 'open_project', { project: 'pjsomeoneelse00000000001' })).content[0].text, /no cloud project/);
  // signing out ends the agent's access too
  await fetch(`${base}/v1/auth/logout`, { method: 'POST', headers: { authorization: `Bearer ${token}` } });
  assert.equal((await rpc(token, 'tools/list')).status, 401);
});

test('registration keeps nothing and refuses redirect URIs that could run in the page; a forged client id is refused', async () => {
  const reg = (b: unknown) => fetch(`${base}/oauth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
  assert.equal((await reg({ redirect_uris: ['javascript:alert(1)'] })).status, 400);
  assert.equal((await reg({ redirect_uris: ['http://evil.example/cb'] })).status, 400, 'plain http only on a loopback address');
  assert.equal((await reg({ redirect_uris: ['https://x.example/cb#frag'] })).status, 400);
  assert.equal((await reg({ redirect_uris: ['http://127.0.0.1:3334/cb'] })).status, 201, 'a CLI listening on this computer');
  // a CLI registers its loopback address with no port and listens on whichever is free (RFC 8252 7.3, Claude Code)
  const cli = ((await (await reg({ redirect_uris: ['http://localhost/callback'] })).json()) as { client_id: string }).client_id;
  const cliAsk = (redirect: string) =>
    fetch(
      `${base}/oauth/authorize?${new URLSearchParams({ response_type: 'code', client_id: cli, redirect_uri: redirect, code_challenge: 'x'.repeat(43), code_challenge_method: 'S256' })}`,
      { redirect: 'manual' },
    );
  assert.equal((await cliAsk('http://localhost:49678/callback')).status, 302, 'any port on the loopback address it registered');
  assert.equal((await cliAsk('http://localhost:49678/other')).status, 400, 'not another path');
  assert.equal((await cliAsk('http://127.0.0.1:49678/callback')).status, 400, 'not another host');
  const { client_id } = (await (await reg({ redirect_uris: [REDIRECT] })).json()) as { client_id: string };
  const forged = client_id.replace(/^mc_[^.]+/, `mc_${Buffer.from(JSON.stringify({ redirect_uris: ['https://evil.example/cb'] })).toString('base64url')}`);
  const q = (id: string, redirect: string) =>
    `${base}/oauth/authorize?${new URLSearchParams({ response_type: 'code', client_id: id, redirect_uri: redirect, code_challenge: 'x'.repeat(43), code_challenge_method: 'S256' })}`;
  assert.equal((await fetch(q(forged, 'https://evil.example/cb'), { redirect: 'manual' })).status, 400);
  assert.equal((await fetch(q(client_id, 'https://evil.example/cb'), { redirect: 'manual' })).status, 400, 'a redirect URI the client did not register');
  const noPkce = await fetch(q(client_id, REDIRECT).replace(/code_challenge=x+/, 'code_challenge='), { redirect: 'manual' });
  assert.equal(new URL(noPkce.headers.get('location')!).searchParams.get('error'), 'invalid_request', 'PKCE is required');
  // a code for another client, or with another redirect, is refused
  assert.equal(
    (await fetch(`${base}/oauth/token`, { method: 'POST', body: new URLSearchParams({ grant_type: 'authorization_code', code: 'junk', code_verifier: 'v' }) }))
      .status,
    400,
  );
});

test('a client may name itself by the URL of its metadata document (CIMD)', async () => {
  const doc = http.createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ client_id: docUrl, client_name: 'ChatGPT', redirect_uris: [REDIRECT] }));
  });
  await new Promise<void>((r) => doc.listen(0, '127.0.0.1', r));
  after(() => doc.close());
  // a real client's document is served over https; this one is reached through the same fetch, so the test only checks
  // that one served over plain http is refused
  const docUrl = `http://127.0.0.1:${(doc.address() as { port: number }).port}/client.json`;
  const q = new URLSearchParams({ response_type: 'code', client_id: docUrl, redirect_uri: REDIRECT, code_challenge: 'x'.repeat(43) });
  assert.equal((await fetch(`${base}/oauth/authorize?${q}`, { redirect: 'manual' })).status, 400, 'a client id URL is https');
});

test("an agent makes a cloud project and edits it with MOGA's own operations; every change lands in its room", async () => {
  const token = await signIn();
  const made = (await tool(token, 'create_project', { name: 'Launch' })).structuredContent;
  assert.match(made.project, /^pj/);
  assert.equal(made.web, `https://app.trymoga.app/?project=${made.project}`);
  assert.equal(made.note, undefined);
  // MOGA opens a cloud project from its newest save, then joins its room: one made here has a save of what it holds
  const card = (await (await fetch(`${base}/v1/projects/${made.project}`, { headers: { authorization: `Bearer ${token}` } })).json()) as {
    latest: string | null;
  };
  assert.ok(card.latest, 'it has a save MOGA opens');
  const open = (await tool(token, 'open_project', { project: made.project })).structuredContent;
  assert.deepEqual(
    open.compositions.map((c: { name: string; width: number; fps: number }) => [c.name, c.width, c.fps]),
    [['main', 1920, 30]],
    'its main composition, as new_project makes it',
  );
  assert.equal(open.name, 'Launch');

  // the same operation, name and schema as `moga mcp` has, with the project's id added
  const tools = (await rpc(token, 'tools/list')).body.result.tools as { name: string; inputSchema: { required: string[] } }[];
  assert.deepEqual(tools.find((t) => t.name === 'new_composition')!.inputSchema.required, ['project', 'name']);
  const before = open.rev;
  const r = (await tool(token, 'new_composition', { project: made.project, name: 'title', duration: 3, format: 'vertical' })).structuredContent;
  assert.ok(r.rev > before, 'the room applied it');
  const title = JSON.parse((await tool(token, 'read_file', { project: made.project, path: 'compositions/title.json' })).content[0].text);
  assert.deepEqual([title.meta.width, title.meta.height, title.meta.duration], [1080, 1920, 3]);
  // a read changes nothing
  const got = (await tool(token, 'get_composition', { project: made.project, name: 'title' })).structuredContent;
  assert.equal(got.meta.duration, 3);
  assert.equal((await tool(token, 'open_project', { project: made.project })).structuredContent.rev, r.rev);
  // a bad input is the operation's own error, as on a computer
  assert.match((await tool(token, 'new_composition', { project: made.project, name: 'x', duration: 'no' })).content[0].text, /duration must match pattern/);
  // the rest through load_tools and run; what needs a machine says where it runs
  const names = (await tool(token, 'load_tools')).structuredContent.operations as string[];
  assert.ok(names.includes('set_format') && !['render', 'undo', 'doctor', 'show_in_studio', 'cloud_sync'].some((n) => names.includes(n)));
  assert.ok(names.includes('nest_composition') && names.includes('use_template'));
  const nested = await tool(token, 'run', { project: made.project, op: 'nest_composition', input: { composition: 'main', nested: 'title' } });
  assert.equal(nested.structuredContent.element, 'title');
  // lint here draws no frame unless asked (there is no browser), and says so in its schema
  const lint = (await rpc(token, 'tools/list')).body.result.tools.find((t: { name: string }) => t.name === 'lint');
  assert.equal(lint.inputSchema.properties.render.default, false);
  // a list answered by an operation is still an object to MCP
  const found = await tool(token, 'search', { project: made.project, kind: 'composition' });
  assert.ok(found.structuredContent && !Array.isArray(found.structuredContent), 'structuredContent is an object');
  await tool(token, 'run', { project: made.project, op: 'set_format', input: { composition: 'title', fps: 60 } });
  assert.equal(JSON.parse((await tool(token, 'read_file', { project: made.project, path: 'compositions/title.json' })).content[0].text).meta.fps, 60);
  assert.match((await tool(token, 'run', { project: made.project, op: 'render', input: {} })).content[0].text, /open_in_moga/);
  // someone else's project is none of theirs to change
  assert.equal((await tool(token, 'new_composition', { project: 'pjsomeoneelse00000000001', name: 'x' })).isError, true);
});

// #2043. Branch records sync live (.branches/records and objects, ops/sync-kinds.ts), so the Worker's copy of the room
// lists the branches the person made on a computer, read-only, with nothing about who made them or where.
test("search kind branch lists a cloud project's branches as a computer's MCP does", async () => {
  const token = await signIn();
  const local = path.join(tmp, 'branches');
  fs.mkdirSync(path.join(local, 'compositions'), { recursive: true });
  fs.writeFileSync(path.join(local, 'moga.json'), JSON.stringify({ name: 'Branches', format: '3.0' }));
  fs.writeFileSync(
    path.join(local, 'compositions/main.tsx'),
    'export default (\n  <Composition id="main" width={640} height={360} fps={30} duration={2}>\n    <Rect id="bar" x={0} y={0} w={60} h={60} />\n  </Composition>\n);\n',
  );
  const ctx = createContext(local);
  const at = checkpoint(ctx.project);
  const cli = { ...ctx, surface: 'cli' as const };
  const heads: Record<string, string> = {};
  for (const [branch, x] of [
    ['Warm', 40],
    ['Cool', 80],
  ] as const) {
    await registry.run('fork_branch', { branch, base: at }, cli);
    heads[branch] = (
      (await registry.run('set_branch_attr', { branch, expected: at, path: 'compositions/main.tsx', element: 'bar', attr: 'x', value: `{${x}}` }, cli)) as {
        head: string;
      }
    ).head;
  }
  const here = await registry.run('search', { kind: 'branch' }, { ...ctx, surface: 'mcp' });
  await ctx.renderer.close();
  // what the room holds: the files live sync carries, as it carries them
  const files: Record<string, unknown> = {};
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const rel = path.relative(local, path.join(d, e.name)).split(path.sep).join('/');
      if (e.isDirectory()) walk(path.join(d, e.name));
      else if (syncedNow(rel)) files[rel] = parseFile(rel, fs.readFileSync(path.join(d, e.name), 'utf8'));
    }
  };
  walk(local);
  assert.ok(Object.keys(files).some((rel) => rel.startsWith('.branches/records/')));
  const made = (await (
    await fetch(`${base}/v1/projects`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: '{"name":"Branches"}',
    })
  ).json()) as { id: string };
  held.set(made.id, { rev: 3, at: null, files });
  const found = await tool(token, 'search', { project: made.id, kind: 'branch' });
  assert.ok(!found.isError, found.content?.[0]?.text);
  const want = ['Cool', 'Warm'].map((branch) => ({ kind: 'branch', branch, base: at, head: heads[branch], paths: ['compositions/main.tsx'] }));
  assert.deepEqual(here, want);
  assert.deepEqual(found.structuredContent.result, want);
  assert.ok(!JSON.stringify(found).includes(local), 'no path of the computer that made them');
  // a page, as anywhere
  const page = await tool(token, 'search', { project: made.id, kind: 'branch', cursor: 0, limit: 1 });
  assert.deepEqual(page.structuredContent.items, want.slice(0, 1));
  assert.equal(page.structuredContent.nextCursor, 1);
  // a read: the room is unchanged
  assert.equal((await tool(token, 'open_project', { project: made.id })).structuredContent.rev, 3);
});

test('ChatGPT signs in for its own URL and only calls individually listed tools', async () => {
  const endpoint = '/mcp/chatgpt';
  const token = await signIn(undefined, endpoint);
  const init = await rpc(null, 'initialize', {}, endpoint);
  assert.doesNotMatch(init.body.result.instructions, /load_tools/);
  const listed = (await rpc(null, 'tools/list', {}, endpoint)).body.result.tools as {
    name: string;
    annotations: { title: string; destructiveHint: boolean; readOnlyHint: boolean; openWorldHint: boolean };
  }[];
  assert.equal(listed.length, 21);
  for (const { name, annotations } of listed) {
    assert.doesNotMatch(annotations.title, /_/);
    assert.equal(annotations.destructiveHint, ['put_composition', 'add_code'].includes(name), name);
    assert.equal(annotations.openWorldHint, false, name);
    assert.equal(annotations.readOnlyHint, !['create_project', 'put_composition', 'new_composition', 'note', 'add_code'].includes(name), name);
  }
  for (const name of ['load_tools', 'run']) {
    assert.ok(!listed.some((t) => t.name === name));
    assert.equal((await rpc(token, 'tools/call', { name }, endpoint)).body.error.code, -32602);
  }
  assert.ok((await rpc(null, 'tools/call', { name: 'read_spec' }, endpoint)).body.result.content[0].text);
  assert.ok((await rpc(token, 'tools/call', { name: 'list_projects' }, endpoint)).body.result.structuredContent);

  const invoke = async (name: string, args: Record<string, unknown>) => {
    const result = (await rpc(token, 'tools/call', { name, arguments: args }, endpoint)).body.result;
    assert.ok(!result.isError, result.content[0].text);
    return result.structuredContent;
  };
  const { project } = await invoke('create_project', { name: 'Review demo' });
  const main = await invoke('get_composition', { project, name: 'main' });
  await invoke('put_composition', {
    project,
    name: 'main',
    composition: { ...main, elements: [...(main.elements ?? []), { id: 'hello', type: 'text', start: 0, end: 1, props: { text: 'Hello' } }] },
  });
  const doc = await invoke('get_composition', { project, name: 'main' });
  assert.equal(doc.elements[0].props.text, 'Hello');
  assert.equal((await invoke('open_in_moga', { project })).web, `https://app.trymoga.app/?project=${project}`);
});
