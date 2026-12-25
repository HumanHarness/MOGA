// UAT deployment isolation, config guards, Hub/Web UAT headers, CORS, and workflow invariants.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { configureWebHub, isProdHubUrl, isUatRuntime, PROD_HUB_URL, resolveWebHubUrl, UAT_HUB_URL, UAT_WEB_HOST } from '../web/src/hub-config.ts';
import { hubUrl, setHubUrl } from '../ops/hub-session.ts';
import { roomUrl } from '../ops/live-sync.ts';
import hubWorker from '../hub/worker.ts';
import webWorker from '../web/worker.ts';
import {
  ACCOUNT_ID,
  assertUatUrl,
  decideDeployOrder,
  parseJsonc,
  PLACEHOLDER_D1_DATABASE_ID,
  PROD_D1_DATABASE_ID,
  PROD_HUB_ADMIN_ORG,
  PROD_WORKOS_CLIENT_ID,
  renderHubUatConfig,
  renderWebUatConfig,
  UAT_HUB_DOMAIN,
  UAT_HUB_WORKER,
  UAT_WEB_DOMAIN,
  UAT_WEB_URL,
  UAT_WEB_WORKER,
  verifyUatWebDist,
  type HubConfig,
  type WebConfig,
} from '../scripts/uat-config.ts';
import { bootPath, checkBundle, chunkPaths, fetchWithRetry } from '../scripts/uat-smoke.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const SAMPLE_D1_ID = '11111111-2222-3333-4444-555555555555';
const SAMPLE_STAGING_CLIENT_ID = 'client_01STAGINGTEST000000000000';
const SAMPLE_STAGING_ORG = 'org_01STAGINGADMIN0000000000';
const SHA_A = 'a'.repeat(40);
const SHA_B = 'b'.repeat(40);

test('web hub config defaults to prod outside UAT and refuses any prod fallback on UAT build or host', () => {
  assert.equal(UAT_HUB_URL, 'https://uat-hub.trymoga.app');
  assert.equal(UAT_WEB_HOST, 'uat-app.trymoga.app');
  assert.equal(resolveWebHubUrl({ hostname: 'app.trymoga.app' }), PROD_HUB_URL);
  assert.equal(resolveWebHubUrl({ configuredHubUrl: `${UAT_HUB_URL}/`, appEnv: 'uat', hostname: UAT_WEB_HOST }), UAT_HUB_URL);
  assert.equal(isProdHubUrl(PROD_HUB_URL), true);
  assert.equal(isProdHubUrl(UAT_HUB_URL), false);
  assert.equal(isUatRuntime({ appEnv: 'uat' }), true);
  assert.equal(isUatRuntime({ hostname: UAT_WEB_HOST }), true);
  assert.equal(isUatRuntime({ hostname: 'uat-preview.trymoga.app' }), true);
  assert.equal(isUatRuntime({ hostname: 'app.trymoga.app' }), false);

  assert.throws(() => resolveWebHubUrl({ appEnv: 'uat' }), /refusing to fall back to production Hub/);
  assert.throws(() => resolveWebHubUrl({ appEnv: 'uat', configuredHubUrl: PROD_HUB_URL }), /may not target production Hub/);
  assert.throws(() => resolveWebHubUrl({ hostname: UAT_WEB_HOST }), /refusing to fall back to production Hub/);
  assert.throws(() => resolveWebHubUrl({ hostname: UAT_WEB_HOST, configuredHubUrl: 'https://hub.trymoga.app/' }), /may not target production Hub/);
  assert.throws(() => resolveWebHubUrl({ configuredHubUrl: 'not-a-url' }), /Invalid VITE_MOGA_HUB_URL/);
  assert.throws(() => resolveWebHubUrl({ configuredHubUrl: 'javascript:alert(1)' }), /Invalid VITE_MOGA_HUB_URL protocol/);
});

test('setHubUrl + configureWebHub wires ops/hub-session and ops/live-sync to UAT Hub', () => {
  const prevHub = process.env.MOGA_HUB_URL;
  const prevGlobal = (globalThis as { mogaHubUrl?: string }).mogaHubUrl;
  try {
    const url = configureWebHub({ configuredHubUrl: UAT_HUB_URL, appEnv: 'uat', hostname: UAT_WEB_HOST });
    setHubUrl(url);
    assert.equal(url, UAT_HUB_URL);
    assert.equal(hubUrl(), UAT_HUB_URL);
    assert.equal(roomUrl('room12345678'), `${UAT_HUB_URL.replace(/^https/, 'wss')}/v1/rooms/room12345678`);
    assert.equal((globalThis as { mogaHubUrl?: string }).mogaHubUrl, UAT_HUB_URL);
  } finally {
    setHubUrl(undefined);
    if (prevHub === undefined) delete process.env.MOGA_HUB_URL;
    else process.env.MOGA_HUB_URL = prevHub;
    if (prevGlobal === undefined) delete (globalThis as { mogaHubUrl?: string }).mogaHubUrl;
    else (globalThis as { mogaHubUrl?: string }).mogaHubUrl = prevGlobal;
  }
});

test('hub/wrangler.uat.jsonc uses uat-hub.trymoga.app with workers_dev/preview_urls disabled and explicit bindings', () => {
  const rawText = fs.readFileSync(path.join(REPO, 'hub/wrangler.uat.jsonc'), 'utf8');
  assert.ok(!rawText.includes(PROD_D1_DATABASE_ID), 'must not contain production D1 id');
  assert.ok(!rawText.includes(PROD_WORKOS_CLIENT_ID), 'must not contain production WorkOS client id');
  assert.ok(!rawText.includes(PROD_HUB_ADMIN_ORG), 'must not contain production WorkOS admin org');
  assert.ok(!rawText.includes('https://hub.trymoga.app'), 'must not reference production Hub domain');
  assert.ok(!rawText.includes('"hub.trymoga.app"'), 'must not bind production Hub custom domain');

  const raw = parseJsonc<HubConfig>(rawText);
  assert.equal(raw.name, UAT_HUB_WORKER);
  assert.equal(raw.account_id, ACCOUNT_ID);
  assert.equal(raw.workers_dev, false);
  assert.equal(raw.preview_urls, false);
  assert.equal(raw.keep_vars, true);
  assert.deepEqual(raw.routes, [{ pattern: UAT_HUB_DOMAIN, custom_domain: true }]);

  // dry-run allows placeholder D1 id and omitted WorkOS client id
  const dry = renderHubUatConfig(raw, { mode: 'dry-run', deploySha: SHA_A });
  assert.equal(dry.d1_databases![0]!.database_id, PLACEHOLDER_D1_DATABASE_ID);
  assert.equal(dry.vars!.MOGA_ENV, 'uat');
  assert.equal(dry.vars!.MOGA_DEPLOY_SHA, SHA_A);

  // rejects workers_dev / preview_urls re-enabled or production route
  assert.throws(() => renderHubUatConfig({ ...raw, workers_dev: true }, { mode: 'dry-run' }), /disable workers_dev/);
  assert.throws(() => renderHubUatConfig({ ...raw, preview_urls: true }, { mode: 'dry-run' }), /disable preview_urls/);
  assert.throws(
    () => renderHubUatConfig({ ...raw, routes: [{ pattern: 'hub.trymoga.app', custom_domain: true }] }, { mode: 'dry-run' }),
    /uat-hub\.trymoga\.app/,
  );

  // real migrate/deploy require explicit non-placeholder UAT D1 id
  assert.throws(() => renderHubUatConfig(raw, { mode: 'migrate' }), /MOGA_UAT_D1_DATABASE_ID is required/);
  assert.throws(() => renderHubUatConfig(raw, { mode: 'migrate', d1DatabaseId: PLACEHOLDER_D1_DATABASE_ID }), /placeholder/);
  assert.throws(() => renderHubUatConfig(raw, { mode: 'migrate', d1DatabaseId: PROD_D1_DATABASE_ID }), /production D1/);
  assert.throws(() => renderHubUatConfig(raw, { mode: 'dry-run', d1DatabaseId: PROD_D1_DATABASE_ID }), /production D1/);

  // Remote migrations and deployments require the WorkOS Staging client id.
  assert.throws(() => renderHubUatConfig(raw, { mode: 'migrate', d1DatabaseId: SAMPLE_D1_ID }), /WORKOS_STAGING_CLIENT_ID is required/);
  assert.throws(() => renderHubUatConfig(raw, { mode: 'deploy', d1DatabaseId: SAMPLE_D1_ID }), /WORKOS_STAGING_CLIENT_ID is required/);
  assert.throws(
    () => renderHubUatConfig(raw, { mode: 'deploy', d1DatabaseId: SAMPLE_D1_ID, workosStagingClientId: PROD_WORKOS_CLIENT_ID }),
    /production WORKOS_CLIENT_ID/,
  );
  assert.throws(
    () =>
      renderHubUatConfig(raw, {
        mode: 'deploy',
        d1DatabaseId: SAMPLE_D1_ID,
        workosStagingClientId: SAMPLE_STAGING_CLIENT_ID,
        hubAdminOrg: PROD_HUB_ADMIN_ORG,
      }),
    /production HUB_ADMIN_ORG/,
  );

  const rendered = renderHubUatConfig(raw, {
    mode: 'deploy',
    d1DatabaseId: SAMPLE_D1_ID,
    workosStagingClientId: SAMPLE_STAGING_CLIENT_ID,
    hubAdminOrg: SAMPLE_STAGING_ORG,
    deploySha: SHA_B,
  });
  assert.equal(rendered.d1_databases![0]!.database_name, 'moga-hub-uat');
  assert.equal(rendered.d1_databases![0]!.database_id, SAMPLE_D1_ID);
  assert.equal(rendered.r2_buckets![0]!.bucket_name, 'moga-hub-uat');
  assert.equal(rendered.vars!.WORKOS_CLIENT_ID, SAMPLE_STAGING_CLIENT_ID);
  assert.equal(rendered.vars!.HUB_ADMIN_ORG, SAMPLE_STAGING_ORG);
  assert.equal(rendered.vars!.MOGA_DEPLOY_SHA, SHA_B);
});

test('web/wrangler.uat.jsonc uses uat-app.trymoga.app with workers_dev/preview_urls disabled and verifyUatWebDist catches miswired bundles', () => {
  const rawText = fs.readFileSync(path.join(REPO, 'web/wrangler.uat.jsonc'), 'utf8');
  assert.ok(!rawText.includes('"app.trymoga.app"'), 'must not bind production web domain');
  assert.ok(!rawText.includes('https://hub.trymoga.app'), 'must not reference production Hub domain');

  const raw = parseJsonc<WebConfig>(rawText);
  assert.equal(raw.name, UAT_WEB_WORKER);
  assert.equal(raw.account_id, ACCOUNT_ID);
  assert.equal(raw.workers_dev, false);
  assert.equal(raw.preview_urls, false);
  assert.equal(raw.keep_vars, true);
  assert.deepEqual(raw.routes, [{ pattern: UAT_WEB_DOMAIN, custom_domain: true }]);

  assert.throws(() => renderWebUatConfig({ ...raw, workers_dev: true }), /disable workers_dev/);
  assert.throws(() => renderWebUatConfig({ ...raw, preview_urls: true }), /disable preview_urls/);
  assert.throws(() => renderWebUatConfig({ ...raw, routes: [{ pattern: 'app.trymoga.app', custom_domain: true }] }), /uat-app\.trymoga\.app/);

  const rendered = renderWebUatConfig(raw, { deploySha: SHA_A });
  assert.equal(rendered.vars!.MOGA_ENV, 'uat');
  assert.equal(rendered.vars!.MOGA_DEPLOY_SHA, SHA_A);

  assert.throws(() => renderWebUatConfig(raw, { hubUrl: PROD_HUB_URL }), /production host/);
  assert.throws(() => assertUatUrl('https://app.trymoga.app', 'web-url'), /production host/);
  assert.throws(() => assertUatUrl('http://uat-hub.trymoga.app', 'hub-url'), /must use https/);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-uat-dist-'));
  try {
    fs.mkdirSync(path.join(tmp, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'index.html'), '<script type="module" src="/assets/boot-abc123.js"></script>');
    fs.writeFileSync(path.join(tmp, 'engine-stage.html'), '<!doctype html>');
    fs.writeFileSync(path.join(tmp, 'engine.html'), '<!doctype html>');
    fs.writeFileSync(path.join(tmp, 'sw.js'), '// sw');

    fs.writeFileSync(path.join(tmp, 'assets/boot-abc123.js'), 'console.log("no hub here");');
    assert.throws(() => verifyUatWebDist(tmp, UAT_HUB_URL), /does not embed UAT Hub URL/);

    fs.writeFileSync(path.join(tmp, 'assets/boot-abc123.js'), `const u="${UAT_HUB_URL}";`);
    assert.throws(() => verifyUatWebDist(tmp, UAT_HUB_URL), /missing the production-fallback guard/);

    fs.writeFileSync(path.join(tmp, 'assets/boot-abc123.js'), `const u="${UAT_HUB_URL}"; throw "refusing to fall back to production Hub";`);
    const ok = verifyUatWebDist(tmp, UAT_HUB_URL);
    assert.equal(ok.bootScript, '/assets/boot-abc123.js');
    assert.equal(ok.checkedFiles, 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('decideDeployOrder prevents delayed stale workflow_run from rolling back a newer UAT deployment', () => {
  assert.equal(
    decideDeployOrder({ webIsCurrent: true, liveSha: null, targetSha: SHA_A, isTargetAncestorOfLive: false, trigger: 'workflow_run', allowRollback: false }),
    'deploy',
  );
  assert.equal(
    decideDeployOrder({ webIsCurrent: true, liveSha: SHA_B, targetSha: SHA_A, isTargetAncestorOfLive: true, trigger: 'workflow_run', allowRollback: false }),
    'skip-stale',
  );
  assert.equal(
    decideDeployOrder({ webIsCurrent: true, liveSha: SHA_A, targetSha: SHA_A, isTargetAncestorOfLive: true, trigger: 'workflow_run', allowRollback: false }),
    'skip-duplicate',
  );
  assert.equal(
    decideDeployOrder({ webIsCurrent: false, liveSha: SHA_A, targetSha: SHA_A, isTargetAncestorOfLive: true, trigger: 'workflow_run', allowRollback: false }),
    'deploy',
  );
  assert.equal(
    decideDeployOrder({ webIsCurrent: true, liveSha: SHA_A, targetSha: SHA_B, isTargetAncestorOfLive: false, trigger: 'workflow_run', allowRollback: false }),
    'deploy',
  );
  assert.equal(
    decideDeployOrder({
      webIsCurrent: true,
      liveSha: SHA_B,
      targetSha: SHA_A,
      isTargetAncestorOfLive: true,
      trigger: 'workflow_dispatch',
      allowRollback: false,
    }),
    'refuse-rollback',
  );
  assert.equal(
    decideDeployOrder({
      webIsCurrent: true,
      liveSha: SHA_B,
      targetSha: SHA_A,
      isTargetAncestorOfLive: true,
      trigger: 'workflow_dispatch',
      allowRollback: true,
    }),
    'deploy',
  );
  assert.equal(
    decideDeployOrder({
      webIsCurrent: true,
      liveSha: SHA_A,
      targetSha: SHA_A,
      isTargetAncestorOfLive: true,
      trigger: 'workflow_dispatch',
      allowRollback: false,
    }),
    'deploy',
  );
});

test('Hub and Web Workers add UAT noindex/SHA headers and browser org CORS without changing production behavior', async () => {
  const dummyEnv = { DB: {} as never, BLOBS: {} as never };
  const dummyCtx = { waitUntil: () => {} };

  // Hub production response stays unchanged
  const prodHub = await hubWorker.fetch(new Request('https://hub.trymoga.app/'), dummyEnv, dummyCtx);
  assert.equal(prodHub.status, 200);
  assert.equal(prodHub.headers.get('x-robots-tag'), null);
  assert.deepEqual(await prodHub.json(), { name: 'MOGA Hub', api: '/v1/packages' });

  // Hub UAT response includes env, sha, no-store, and noindex
  const uatHub = await hubWorker.fetch(new Request(`${UAT_HUB_URL}/`), { ...dummyEnv, MOGA_ENV: 'uat', MOGA_DEPLOY_SHA: SHA_A }, dummyCtx);
  assert.equal(uatHub.status, 200);
  assert.equal(uatHub.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.equal(uatHub.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await uatHub.json(), { name: 'MOGA Hub', api: '/v1/packages', env: 'uat', sha: SHA_A });

  // Hub CORS preflight allows PATCH (org rename) and x-moga-space / x-moga-visibility / x-moga-request
  const preflight = await hubWorker.fetch(
    new Request(`${UAT_HUB_URL}/v1/orgs/org_1`, {
      method: 'OPTIONS',
      headers: {
        origin: UAT_WEB_URL,
        'access-control-request-method': 'PATCH',
        'access-control-request-headers': 'authorization, content-type, x-moga-space, x-moga-visibility, x-moga-request',
      },
    }),
    { ...dummyEnv, MOGA_ENV: 'uat' },
    dummyCtx,
  );
  assert.equal(preflight.status, 204);
  assert.match(preflight.headers.get('access-control-allow-methods') ?? '', /\bPATCH\b/);
  for (const h of ['x-moga-space', 'x-moga-visibility', 'x-moga-request']) {
    assert.match(preflight.headers.get('access-control-allow-headers') ?? '', new RegExp(`\\b${h}\\b`));
  }

  // Web production response stays unchanged; UAT adds noindex and deploy SHA
  const assets = { fetch: async () => new Response('<!doctype html>', { headers: { 'content-type': 'text/html', 'cache-control': 'public, max-age=0' } }) };
  const prodWeb = await webWorker.fetch(new Request('https://app.trymoga.app/'), { ASSETS: assets });
  assert.equal(prodWeb.headers.get('x-robots-tag'), null);
  assert.equal(prodWeb.headers.get('x-moga-deploy-sha'), null);

  const uatWeb = await webWorker.fetch(new Request(`${UAT_WEB_URL}/`), {
    ASSETS: assets,
    MOGA_ENV: 'uat',
    MOGA_DEPLOY_SHA: SHA_B,
  });
  assert.equal(uatWeb.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.equal(uatWeb.headers.get('x-moga-deploy-sha'), SHA_B);
});

test('deploy-uat.yml workflow follows feature/wgpu only, serialized, pinned to tested SHA, uses custom domains and WORKOS_STAGING_ADMIN_ORG', () => {
  const ymlPath = path.join(REPO, '.github/workflows/deploy-uat.yml');
  const raw = fs.readFileSync(ymlPath, 'utf8');
  const doc = parseYaml(raw) as {
    on: Record<string, unknown>;
    permissions: Record<string, string>;
    jobs: Record<
      string,
      {
        if?: string;
        needs?: string;
        concurrency?: { group?: string; 'cancel-in-progress'?: boolean };
        environment?: { name?: string; url?: string };
      }
    >;
  };

  // Never triggered by pull requests
  assert.equal(doc.on.pull_request, undefined);
  assert.equal(doc.on.pull_request_target, undefined);
  assert.ok(doc.on.workflow_run);
  assert.ok(doc.on.workflow_dispatch);

  // Least-privilege permissions
  assert.deepEqual(doc.permissions, { contents: 'read' });

  // UAT follows feature/wgpu, never main's released line: main's older Hub would reject what feature/wgpu publishes
  assert.deepEqual((doc.on.workflow_run as { branches?: string[] }).branches, ['feature/wgpu']);
  assert.match(raw, /git merge-base --is-ancestor "\$TARGET_SHA" origin\/feature\/wgpu/);
  assert.ok(!raw.includes('origin/main'), 'deploy-uat.yml must not deploy commits from main');

  // The first job trusts only a successful push on feature/wgpu from the same repo, or workflow_dispatch from main or feature/wgpu
  const buildIf = doc.jobs['build-web']?.if ?? '';
  assert.match(buildIf, /workflow_run\.event == 'push'/);
  assert.match(buildIf, /workflow_run\.conclusion == 'success'/);
  assert.match(buildIf, /workflow_run\.head_branch == 'feature\/wgpu'/);
  assert.match(buildIf, /workflow_run\.head_repository\.full_name == github\.repository/);
  assert.match(buildIf, /github\.ref == 'refs\/heads\/main'/);
  assert.match(buildIf, /github\.ref == 'refs\/heads\/feature\/wgpu'/);
  // Two runners to wait for, not one: what builds the site never shares a runner with the Cloudflare token
  assert.deepEqual(Object.keys(doc.jobs), ['build-web', 'deploy', 'nothing-deployed']);
  assert.doesNotMatch(JSON.stringify(doc.jobs['nothing-deployed']), /secrets\.|environment/);
  assert.equal(doc.jobs['build-web']?.environment, undefined, 'build-web must not load uat environment credentials');
  assert.ok(!JSON.stringify(doc.jobs['build-web']).includes('secrets.'), 'build-web must not read a secret');
  assert.equal(doc.jobs.deploy?.needs, 'build-web');
  assert.equal(doc.jobs.deploy?.if, undefined, 'deploy must not run after a skipped or failed build');

  // Deploy job is serialized, scoped to uat environment, uses fixed custom domains and WORKOS_STAGING_ADMIN_ORG
  assert.equal(doc.jobs.deploy?.concurrency?.group, 'deploy-uat');
  assert.equal(doc.jobs.deploy?.concurrency?.['cancel-in-progress'], false);
  assert.equal(doc.jobs.deploy?.environment?.name, 'uat');
  assert.match(raw, /https:\/\/uat-hub\.trymoga\.app/);
  assert.match(raw, /https:\/\/uat-app\.trymoga\.app/);
  assert.match(raw, /WORKOS_STAGING_ADMIN_ORG/);
  assert.ok(!raw.includes('workers.dev'), 'deploy-uat.yml must use fixed custom domains, not workers.dev');

  // Never references production hosts or Worker-only secrets
  for (const forbidden of [
    'https://hub.trymoga.app',
    'https://app.trymoga.app',
    'WORKOS_API_KEY',
    'WORKOS_WEBHOOK_SECRET',
    'HUB_ADMIN_TOKEN',
    'WAFFO_TEST_PRIVATE_KEY',
  ]) {
    assert.ok(!raw.includes(forbidden), `deploy-uat.yml must not reference ${forbidden}`);
  }
});

test('UAT verifies push CI and the live branch after building, before either Worker changes', (t) => {
  const raw = fs.readFileSync(path.join(REPO, '.github/workflows/deploy-uat.yml'), 'utf8');
  const steps: { id?: string; if?: string; shell?: string; run?: string }[] = parseYaml(raw).jobs.deploy.steps;
  const gate = steps.findIndex((step) => step.id === 'gate');
  assert.ok(gate > 0);
  assert.match(steps[gate - 1].run!, /deploy-web --dry-run/);
  assert.match(steps[gate].if!, /DRY_RUN != 'true'/);
  assert.doesNotMatch(raw, /skip_web|--skip-web/i);
  for (const step of steps.slice(gate + 1, gate + 5)) {
    assert.equal(step.if, "steps.gate.outputs.decision == 'deploy' || steps.gate.outputs.decision == 'rollback'");
  }
  const repo = 'test/moga';
  const green = {
    head_sha: SHA_A,
    head_branch: 'feature/wgpu',
    head_repository: { full_name: repo },
    event: 'push',
    status: 'completed',
    conclusion: 'success',
  };
  assert.match(steps[gate + 4].run!, /smoke .*--sha "\$TARGET_SHA"/);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'uat-gate-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const script = path.join(tmp, 'gate');
  const output = path.join(tmp, 'output');
  const stub = path.join(tmp, 'github.cjs');
  assert.equal(steps[gate].shell, 'node --unhandled-rejections=strict {0}');
  fs.writeFileSync(script, steps[gate].run!);
  fs.writeFileSync(
    stub,
    `
    const { head, run, newest, failure } = JSON.parse(process.env.FIXTURE);
    const base = 'https://api.github.com/repos/test/moga/';
    global.fetch = async url => {
      if (url === base + 'git/ref/heads/feature/wgpu') return Response.json({ object: { sha: head } });
      if (url === base + 'compare/' + process.env.TARGET_SHA + '...' + head + '?per_page=1')
        return Response.json({ status: failure === 'diverged' ? 'diverged' : 'ahead', merge_base_commit: { sha: process.env.TARGET_SHA } });
      if (url === base + 'actions/workflows/ci.yml/runs?branch=feature%2Fwgpu&event=push&per_page=1')
        return Response.json({ workflow_runs: [{ head_sha: newest }] });
      if (url !== base + 'actions/workflows/ci.yml/runs?branch=feature%2Fwgpu&event=push&head_sha=' + process.env.TARGET_SHA + '&per_page=1')
        throw Error('Unexpected URL: ' + url);
      if (failure === 'api') return new Response(null, { status: 403 });
      return Response.json({ workflow_runs: run ? [run] : [] });
    };
  `,
  );
  /** `newest`: the newest commit a push CI ran on; the branch's head, unless later commits changed documents alone. */
  function check(head: string, run: object | null, env = {}, failure = '', newest = head) {
    fs.writeFileSync(output, '');
    const result = spawnSync(process.execPath, ['--unhandled-rejections=strict', script], {
      cwd: tmp,
      encoding: 'utf8',
      env: {
        NODE_OPTIONS: '--require ./github.cjs',
        GITHUB_REPOSITORY: repo,
        GITHUB_OUTPUT: output,
        TARGET_SHA: SHA_A,
        TRIGGER: 'workflow_run',
        FIXTURE: JSON.stringify({ head, run, newest, failure }),
        ...env,
      },
    });
    if (failure === 'api' || head === 'invalid') {
      assert.equal(result.status, 1);
      assert.match(result.stderr, /GitHub returned 403|Invalid branch head/);
    } else assert.equal(result.status, 0, result.stderr);
    return fs.readFileSync(output, 'utf8').trim();
  }
  assert.equal(check(SHA_A, green, {}, 'api'), '');
  assert.equal(check('invalid', green), '');
  assert.equal(check(SHA_A, green, { TRIGGER: 'workflow_dispatch' }), 'decision=deploy');
  assert.equal(check(SHA_A, green), 'decision=deploy');
  assert.equal(check(SHA_B, green), 'decision=stale');
  // the commits after it started no CI, so nothing else will deploy it
  assert.equal(check(SHA_B, green, {}, '', SHA_A), 'decision=deploy');
  assert.equal(check(SHA_B, { ...green, conclusion: 'failure' }, {}, '', SHA_A), 'decision=unverified');
  assert.equal(check(SHA_B, green, {}, 'diverged', SHA_A), 'decision=unverified');
  for (const change of [{ status: 'in_progress' }, { conclusion: 'failure' }, { head_sha: SHA_B }, { event: 'pull_request' }, { head_repository: null }]) {
    assert.equal(check(SHA_A, { ...green, ...change }), 'decision=unverified');
  }
  const manual = { TRIGGER: 'workflow_dispatch', ALLOW_ROLLBACK: 'true' };
  assert.equal(check(SHA_A, null), 'decision=unverified');
  assert.equal(check(SHA_B, null, { ...manual, INPUT_REF: SHA_A }, 'diverged'), 'decision=unverified');
  assert.equal(check(SHA_B, null, { ...manual, INPUT_REF: SHA_A.slice(0, 8) }), 'decision=stale');
  assert.equal(check(SHA_B, null, manual), 'decision=stale');
  assert.equal(check(SHA_B, null, { ...manual, INPUT_REF: SHA_A }), 'decision=rollback');
  assert.equal(check(SHA_A, null, { ...manual, INPUT_REF: SHA_A }), 'decision=unverified');
});

const INDEX = '<html><script type="module" src="/assets/boot-A1.js"></script></html>';
const BOOT = 'import"./moga-B2.js";const a=()=>import(`./serve-C3.js`),b=()=>import(\'./moga-B2.js\');';
/** A site's scripts, each answering its statuses in turn, the last from then on. */
function site(t: TestContext, files: Record<string, { status?: number[]; body: string; type?: string }>) {
  const asked: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const p = url.slice(UAT_WEB_URL.length);
    const n = asked.filter((x) => x === p).length;
    asked.push(p);
    const f = files[p];
    if (!f) return new Response('not found', { status: 404 });
    const status = f.status?.[Math.min(n, f.status.length - 1)] ?? 200;
    if (status === 0) throw new Error('socket hang up');
    return new Response(status === 200 ? f.body : 'not served yet', { status, headers: { 'content-type': f.type ?? 'text/javascript' } });
  });
  return asked;
}

test('the smoke check reads the boot script and each chunk it imports from the page', () => {
  assert.equal(bootPath(INDEX), '/assets/boot-A1.js');
  assert.equal(bootPath('<html></html>'), null);
  assert.deepEqual(chunkPaths(BOOT), ['/assets/moga-B2.js', '/assets/serve-C3.js']);
});

test('a boot script or chunk not served yet is asked for again', async (t) => {
  const asked = site(t, {
    '/assets/boot-A1.js': { status: [404, 200], body: BOOT },
    '/assets/moga-B2.js': { status: [0, 503, 200], body: `hub("${UAT_HUB_URL}")` },
    '/assets/serve-C3.js': { body: '' },
  });
  await checkBundle(UAT_WEB_URL, INDEX, UAT_HUB_URL, 3, 0);
  assert.equal(asked.filter((p) => p.includes('boot')).length, 2);
  assert.equal(asked.filter((p) => p.includes('moga')).length, 3);
});

test('a script that stays unavailable fails with its own address and status', async (t) => {
  const served = { '/assets/boot-A1.js': { body: BOOT }, '/assets/moga-B2.js': { body: UAT_HUB_URL }, '/assets/serve-C3.js': { body: '' } };
  const failsWith = async (files: Parameters<typeof site>[1], message: string) => {
    site(t, files);
    await assert.rejects(checkBundle(UAT_WEB_URL, INDEX, UAT_HUB_URL, 2, 0), { message });
    t.mock.restoreAll();
  };
  const at = `Smoke check failed for ${UAT_WEB_URL}/assets/`;
  await failsWith({ ...served, '/assets/moga-B2.js': { status: [404], body: '' } }, `${at}moga-B2.js: expected 200, got 404`);
  // even when another script names the Hub
  await failsWith({ ...served, '/assets/serve-C3.js': { status: [503], body: '' } }, `${at}serve-C3.js: expected 200, got 503`);
  await failsWith({ ...served, '/assets/boot-A1.js': { status: [500], body: '' } }, `${at}boot-A1.js: expected 200, got 500`);
  await failsWith({ ...served, '/assets/moga-B2.js': { body: INDEX, type: 'text/html' } }, `${at}moga-B2.js: expected JavaScript, got text/html`);
  await failsWith(
    { ...served, '/assets/moga-B2.js': { body: '' } },
    `Served UAT Web bundle at ${UAT_WEB_URL}/assets/boot-A1.js and its 2 chunks do not contain UAT Hub URL ${UAT_HUB_URL}`,
  );
  await assert.rejects(checkBundle(UAT_WEB_URL, '<html></html>', UAT_HUB_URL, 1, 0), /missing \/assets\/boot-\*\.js/);
});

test('the smoke check keeps what was wrong last, a check that throws included', async (t) => {
  site(t, { '/x': { body: 'not json' } });
  await assert.rejects(
    fetchWithRetry(`${UAT_WEB_URL}/x`, undefined, (_, text) => (JSON.parse(text), null), 2, 0),
    /Smoke check failed for https:\/\/uat-app\.trymoga\.app\/x: .*not valid JSON/,
  );
});

test('a run that deploys nothing warns so, with why; one that deploys, or a dry run, does not', (t) => {
  const { deploy, 'nothing-deployed': job } = parseYaml(fs.readFileSync(path.join(REPO, '.github/workflows/deploy-uat.yml'), 'utf8')).jobs;
  // a job of its own, there only when nothing was deployed; skipped when the deploy failed, which is red already
  assert.equal(job.if, "needs.build-web.outputs.dry_run != 'true' && needs.deploy.outputs.decision != 'deploy' && needs.deploy.outputs.decision != 'rollback'");
  assert.equal(deploy.outputs.decision, '${{ steps.gate.outputs.decision || steps.stale.outputs.decision }}');
  const [step] = job.steps as { shell: string; run: string }[];
  assert.equal(step!.shell, 'node --unhandled-rejections=strict {0}');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'uat-warn-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  fs.writeFileSync(path.join(tmp, 'warn'), step!.run!);
  fs.writeFileSync(
    path.join(tmp, 'github.cjs'),
    `global.fetch = async () => process.env.HEAD ? Response.json({ object: { sha: process.env.HEAD } }) : new Response(null, { status: 503 });`,
  );
  const warned = (env: Record<string, string>) => {
    const summary = path.join(tmp, 'summary');
    fs.writeFileSync(summary, '');
    const r = spawnSync(process.execPath, [path.join(tmp, 'warn')], {
      cwd: tmp,
      encoding: 'utf8',
      env: { NODE_OPTIONS: '--require ./github.cjs', GITHUB_REPOSITORY: 'test/moga', GITHUB_STEP_SUMMARY: summary, TARGET_SHA: SHA_A, ...env },
    });
    assert.equal(r.status, 0, r.stderr);
    const said = /^::warning title=Nothing deployed to UAT::(.*)$/m.exec(r.stdout)?.[1];
    assert.ok(said, r.stdout);
    assert.equal(fs.readFileSync(summary, 'utf8'), `> [!WARNING]\n> ${said}\n\n`);
    return said;
  };
  const end = `. ${SHA_A} was not deployed by this run.`;
  assert.equal(warned({ DECISION: 'stale', HEAD: SHA_B }), `Nothing deployed: feature/wgpu is now at ${SHA_B}${end}`);
  assert.equal(warned({ DECISION: 'stale' }), `Nothing deployed: feature/wgpu is now at another commit (GitHub returned 503)${end}`);
  assert.equal(warned({ DECISION: 'skip-stale', LIVE_SHA: SHA_B }), `Nothing deployed: UAT already runs the newer ${SHA_B}${end}`);
  assert.equal(warned({ DECISION: 'skip-duplicate' }), `Nothing deployed: UAT already runs this commit${end}`);
  assert.equal(warned({ DECISION: 'unverified' }), `Nothing deployed: its push CI run, or its place on feature/wgpu, could not be verified${end}`);
  assert.equal(warned({ DECISION: '' }), `Nothing deployed: the decision was missing${end}`);
});

test('the site is made of what the push CI built: every part it needs is in the artifact, and kept from a push only', () => {
  type Step = { if?: string; run?: string; with?: Record<string, string> };
  const steps = (file: string, job: string): Step[] => parseYaml(fs.readFileSync(path.join(REPO, '.github/workflows', file), 'utf8')).jobs[job].steps;
  const kept = steps('ci.yml', 'ui-perf').find((s) => s.with?.name === 'web-parts');
  assert.ok(steps('deploy-uat.yml', 'build-web').some((s) => s.with?.name === 'web-parts'));
  assert.equal(kept?.if, "github.event_name == 'push'");
  const folders = kept!.with!.path!.trim().split(/\s+/);
  const script = fs.readFileSync(path.join(REPO, 'scripts/uat-deploy.ts'), 'utf8');
  const parts = [...script.match(/WEB_PARTS = \[(.*)\]/)![1]!.matchAll(/'(.*?)'/g)].map((m) => m[1]!);
  assert.ok(parts.length);
  for (const part of parts)
    assert.ok(
      folders.some((f) => part.startsWith(f)),
      `ci.yml's web-parts has no ${part}`,
    );
});
