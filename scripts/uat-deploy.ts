#!/usr/bin/env node
// Reusable Cloudflare UAT deployment, migration, dry-run, and smoke-check CLI.
// Targets ONLY moga-hub-uat and moga-web-uat; explicitly refuses production IDs, routes, and hosts.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { buildDenoiseWasm, buildEngineWasm } from './engine-wasm.ts';
import {
  assertUatUrl,
  decideDeployOrder,
  parseJsonc,
  renderHubUatConfig,
  renderWebUatConfig,
  UAT_HUB_RESOURCE,
  UAT_HUB_URL,
  UAT_WEB_URL,
  verifyUatWebDist,
  type HubConfig,
  type WebConfig,
} from './uat-config.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const HUB_TEMPLATE = path.join(ROOT, 'hub/wrangler.uat.jsonc');
const HUB_GENERATED = path.join(ROOT, 'hub/.wrangler.uat.generated.json');
const WEB_TEMPLATE = path.join(ROOT, 'web/wrangler.uat.jsonc');
const WEB_GENERATED = path.join(ROOT, 'web/.wrangler.uat.generated.json');
const WEB_DIST = path.join(ROOT, 'web/dist');

function run(cmd: string, args: string[], env: NodeJS.ProcessEnv = process.env) {
  execFileSync(cmd, args, { cwd: ROOT, stdio: 'inherit', env, shell: process.platform === 'win32' });
}

function withTempConfig<T>(targetPath: string, content: object, fn: (configPath: string) => T): T {
  fs.writeFileSync(targetPath, JSON.stringify(content, null, 2) + '\n', { mode: 0o600 });
  try {
    return fn(targetPath);
  } finally {
    fs.rmSync(targetPath, { force: true });
  }
}

function writeGhOutput(entries: Record<string, string>) {
  const outFile = process.env.GITHUB_OUTPUT;
  if (!outFile) return;
  const lines = Object.entries(entries)
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
  fs.appendFileSync(outFile, `${lines}\n`);
}

function gitOk(args: string[]): boolean {
  const r = spawnSync('git', args, { cwd: ROOT, stdio: 'ignore' });
  return r.status === 0;
}

async function fetchLiveUatSha(hubUrl: string): Promise<string | null> {
  let sha: string | null = null;
  await fetchWithRetry(
    `${hubUrl}/`,
    { headers: { accept: 'application/json' } },
    (res, text) => {
      if (res.status !== 200) return `unable to read deployed UAT Hub version (HTTP ${res.status})`;
      const body = JSON.parse(text) as { name?: unknown; api?: unknown; env?: unknown; sha?: unknown };
      if (body.name !== 'MOGA Hub' || body.api !== '/v1/packages') return 'unexpected Hub identity';
      if (body.env === undefined && body.sha === undefined) return null;
      if (body.env !== 'uat' || typeof body.sha !== 'string' || !/^[0-9a-f]{40}$/i.test(body.sha)) {
        return 'invalid UAT Hub deployment metadata';
      }
      sha = body.sha.toLowerCase();
      return null;
    },
    3,
  );
  return sha;
}

async function webHasDeployedSha(webUrl: string, targetSha: string): Promise<boolean> {
  try {
    const res = await fetch(`${webUrl}/`, { method: 'HEAD', signal: AbortSignal.timeout(10_000) });
    return res.ok && res.headers.get('x-moga-deploy-sha') === targetSha;
  } catch {
    return false;
  }
}

async function cmdCheckStale(opts: {
  targetSha: string;
  hubUrl: string;
  webUrl: string;
  skipWeb: boolean;
  trigger: 'workflow_run' | 'workflow_dispatch';
  allowRollback: boolean;
}) {
  const hubUrl = assertUatUrl(opts.hubUrl, 'hub-url');
  const webUrl = assertUatUrl(opts.webUrl, 'web-url');
  if (!/^[0-9a-f]{40}$/i.test(opts.targetSha)) throw new Error(`--target-sha must be a 40-char commit SHA (got "${opts.targetSha}")`);
  const liveSha = await fetchLiveUatSha(hubUrl);
  const liveInGit = !!liveSha && gitOk(['cat-file', '-e', `${liveSha}^{commit}`]);
  if (liveSha && !liveInGit && !opts.allowRollback) throw new Error(`The deployed UAT commit ${liveSha} is not in this checkout; refusing to replace it.`);
  const isTargetAncestorOfLive = liveInGit && gitOk(['merge-base', '--is-ancestor', opts.targetSha, liveSha!]);
  const webIsCurrent = opts.skipWeb || (liveSha === opts.targetSha && opts.trigger === 'workflow_run' && (await webHasDeployedSha(webUrl, opts.targetSha)));
  const decision = decideDeployOrder({
    liveSha: liveInGit ? liveSha : null,
    webIsCurrent,
    targetSha: opts.targetSha,
    isTargetAncestorOfLive,
    trigger: opts.trigger,
    allowRollback: opts.allowRollback,
  });
  console.log(`UAT stale check: live=${liveSha ?? 'none'} (in_git=${liveInGit}) target=${opts.targetSha} trigger=${opts.trigger} -> ${decision}`);
  if (decision === 'refuse-rollback') {
    throw new Error(
      `Refusing to roll back UAT from newer commit ${liveSha} to older commit ${opts.targetSha}. Pass allow_rollback=true on workflow_dispatch to roll back intentionally.`,
    );
  }
  const shouldDeploy = decision === 'deploy';
  writeGhOutput({
    live_sha: liveSha ?? '',
    decision,
    should_deploy: shouldDeploy ? 'true' : 'false',
  });
}

function cmdMigrateHub(dryRun: boolean, requireConfig: boolean) {
  const raw = parseJsonc<HubConfig>(fs.readFileSync(HUB_TEMPLATE, 'utf8'));
  const rendered = renderHubUatConfig(raw, {
    mode: dryRun && !requireConfig ? 'dry-run' : 'migrate',
    d1DatabaseId: process.env.MOGA_UAT_D1_DATABASE_ID,
    workosStagingClientId: process.env.WORKOS_STAGING_CLIENT_ID,
    hubAdminOrg: process.env.WORKOS_STAGING_ADMIN_ORG,
  });
  if (dryRun) {
    console.log(`UAT Hub migration dry-run validated: database=${rendered.d1_databases![0]!.database_name} id=${rendered.d1_databases![0]!.database_id}`);
    return;
  }
  withTempConfig(HUB_GENERATED, rendered, (cfg) => {
    run('pnpm', ['exec', 'wrangler', 'd1', 'migrations', 'apply', UAT_HUB_RESOURCE, '--remote', '--config', cfg]);
  });
}

function cmdDeployHub(dryRun: boolean, sha?: string) {
  const raw = parseJsonc<HubConfig>(fs.readFileSync(HUB_TEMPLATE, 'utf8'));
  const rendered = renderHubUatConfig(raw, {
    mode: dryRun ? 'dry-run' : 'deploy',
    d1DatabaseId: process.env.MOGA_UAT_D1_DATABASE_ID,
    workosStagingClientId: process.env.WORKOS_STAGING_CLIENT_ID,
    hubAdminOrg: process.env.WORKOS_STAGING_ADMIN_ORG,
    deploySha: sha,
  });
  withTempConfig(HUB_GENERATED, rendered, (cfg) => {
    const args = ['exec', 'wrangler', 'deploy', '--config', cfg];
    if (dryRun) args.push('--dry-run');
    run('pnpm', args);
  });
}

function cmdBuildWeb(hubUrlRaw: string, skipStudio: boolean) {
  const hubUrl = assertUatUrl(hubUrlRaw, 'hub-url');
  const buildEnv: NodeJS.ProcessEnv = {
    ...process.env,
    VITE_MOGA_ENV: 'uat',
    VITE_MOGA_HUB_URL: hubUrl,
  };
  if (!skipStudio && !process.env.MOGA_WEB_STUDIO) {
    run('pnpm', ['web:studio'], buildEnv);
  }
  // the engine's Wasm build, which the tab draws TSX compositions with (web/src/engine-draw.ts)
  buildEngineWasm();
  // and the denoiser's, which it takes a sound's noise out with (web/src/denoise-job.ts)
  buildDenoiseWasm();
  run('pnpm', ['exec', 'vite', 'build', '--config', 'web/vite.config.ts'], buildEnv);
  const verified = verifyUatWebDist(WEB_DIST, hubUrl);
  console.log(`Verified UAT Studio Web bundle: boot=${verified.bootScript} (${verified.checkedFiles} asset chunks, hub=${hubUrl})`);
}

function cmdDeployWeb(dryRun: boolean, hubUrlRaw: string, sha?: string) {
  const hubUrl = assertUatUrl(hubUrlRaw, 'hub-url');
  verifyUatWebDist(WEB_DIST, hubUrl);
  const raw = parseJsonc<WebConfig>(fs.readFileSync(WEB_TEMPLATE, 'utf8'));
  const rendered = renderWebUatConfig(raw, { hubUrl, deploySha: sha });
  withTempConfig(WEB_GENERATED, rendered, (cfg) => {
    const args = ['exec', 'wrangler', 'deploy', '--config', cfg];
    if (dryRun) args.push('--dry-run');
    run('pnpm', args);
  });
}

async function fetchWithRetry(url: string, init: RequestInit | undefined, check: (res: Response, text: string) => string | null, attempts = 6): Promise<void> {
  let lastErr = '';
  for (let i = 1; i <= attempts; i++) {
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(15_000) });
      const text = await res.text();
      const problem = check(res, text);
      if (!problem) return;
      lastErr = problem;
    } catch (e) {
      lastErr = (e as Error).message;
    }
    if (i < attempts) await new Promise((r) => setTimeout(r, i * 2000));
  }
  throw new Error(`Smoke check failed for ${url}: ${lastErr}`);
}

async function cmdSmoke(opts: { hubUrl: string; webUrl: string; sha?: string; skipWeb: boolean }) {
  const hubUrl = assertUatUrl(opts.hubUrl, 'hub-url');
  const webUrl = assertUatUrl(opts.webUrl, 'web-url');
  const expectedSha = opts.sha?.trim().toLowerCase();

  // 1. Hub root identity, noindex, and exact deployed SHA
  await fetchWithRetry(`${hubUrl}/`, undefined, (res, text) => {
    if (res.status !== 200) return `expected 200, got ${res.status}`;
    if (!(res.headers.get('x-robots-tag') ?? '').includes('noindex')) return 'missing x-robots-tag: noindex';
    const body = JSON.parse(text) as { name?: string; env?: string; sha?: string };
    if (body.name !== 'MOGA Hub' || body.env !== 'uat') return `unexpected Hub identity: ${text}`;
    if (expectedSha && body.sha !== expectedSha) return `expected sha ${expectedSha}, got ${body.sha ?? 'none'}`;
    return null;
  });
  console.log(`smoke ok: Hub root (${hubUrl}/)`);

  // 2. Hub D1 listing route works after migrations
  await fetchWithRetry(`${hubUrl}/v1/packages`, undefined, (res, text) => {
    if (res.status !== 200) return `expected 200, got ${res.status}: ${text.slice(0, 200)}`;
    const body = JSON.parse(text) as { packages?: unknown };
    if (!Array.isArray(body.packages)) return `expected packages array, got ${text.slice(0, 200)}`;
    return null;
  });
  console.log(`smoke ok: Hub D1 listing (${hubUrl}/v1/packages)`);

  // 3. Hub CORS preflight for Studio Web organization + space headers
  await fetchWithRetry(
    `${hubUrl}/v1/orgs/org_smoke`,
    {
      method: 'OPTIONS',
      headers: {
        origin: webUrl,
        'access-control-request-method': 'PATCH',
        'access-control-request-headers': 'authorization, content-type, x-moga-space',
      },
    },
    (res) => {
      if (res.status !== 204) return `expected 204, got ${res.status}`;
      const methods = res.headers.get('access-control-allow-methods') ?? '';
      const headers = (res.headers.get('access-control-allow-headers') ?? '').toLowerCase();
      if (!methods.includes('PATCH')) return `CORS methods missing PATCH: "${methods}"`;
      if (!headers.includes('x-moga-space')) return `CORS headers missing x-moga-space: "${headers}"`;
      return null;
    },
  );
  console.log('smoke ok: Hub CORS preflight (PATCH + x-moga-space)');

  // 4. Hub WorkOS Staging client id is wired (missing client_id returns 503; wired returns 400 for empty body)
  await fetchWithRetry(`${hubUrl}/v1/auth/token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }, (res, text) =>
    res.status === 400 ? null : `expected 400 (WORKOS_CLIENT_ID wired), got ${res.status}: ${text.slice(0, 200)}`,
  );
  console.log('smoke ok: Hub auth endpoint has WorkOS Staging client id wired');

  // 5. Pancake Test Mode routes stay safely gated (503 when not configured yet, or 401 when configured without auth/signature)
  await fetchWithRetry(`${hubUrl}/v1/billing/test/checkout`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }, (res) =>
    res.status === 503 || res.status === 401 ? null : `expected 503 or 401, got ${res.status}`,
  );
  await fetchWithRetry(`${hubUrl}/v1/webhooks/waffo/test`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }, (res) =>
    res.status === 503 || res.status === 401 ? null : `expected 503 or 401, got ${res.status}`,
  );
  console.log('smoke ok: Hub Pancake Test Mode checkout & webhook routes safely gated');

  if (opts.skipWeb) return;

  // 6. Web Studio root, noindex, SHA header, and served boot bundle targets UAT Hub
  let html = '';
  await fetchWithRetry(`${webUrl}/`, undefined, (res, text) => {
    if (res.status !== 200) return `expected 200, got ${res.status}`;
    if (!(res.headers.get('content-type') ?? '').startsWith('text/html')) return `expected text/html, got ${res.headers.get('content-type')}`;
    if (!(res.headers.get('x-robots-tag') ?? '').includes('noindex')) return 'missing x-robots-tag: noindex';
    if (expectedSha && res.headers.get('x-moga-deploy-sha') !== expectedSha) {
      return `expected x-moga-deploy-sha=${expectedSha}, got ${res.headers.get('x-moga-deploy-sha') ?? 'none'}`;
    }
    html = text;
    return null;
  });
  const bootMatch = /<script type="module" src="(\/assets\/boot-[^"]+\.js)"><\/script>/.exec(html);
  if (!bootMatch) throw new Error(`UAT Web index.html at ${webUrl}/ is missing /assets/boot-*.js`);
  const bootUrl = `${webUrl}${bootMatch[1]}`;
  const bootText = await (await fetch(bootUrl, { signal: AbortSignal.timeout(15_000) })).text();
  // the minifier writes dynamic import() specifiers as `./x.js` template literals, not only as quoted strings
  const extraChunks = [...bootText.matchAll(/["'`](\.\/[^"'`]+\.js)["'`]/g)].map((m) => `${webUrl}/assets/${m[1]!.slice(2)}`);
  const bundleTexts = [bootText];
  for (const chunkUrl of new Set(extraChunks)) {
    const r = await fetch(chunkUrl, { signal: AbortSignal.timeout(15_000) });
    if (r.ok) bundleTexts.push(await r.text());
  }
  const combined = bundleTexts.join('\n');
  if (!combined.includes(hubUrl)) throw new Error(`Served UAT Web bundle at ${bootUrl} does not contain UAT Hub URL ${hubUrl}`);
  console.log(`smoke ok: Web Studio root & bundle wired to ${hubUrl}`);

  // 7. Stage/engine pages keep no-transform and relay enforces same-origin
  for (const p of ['/stage.html', '/engine.html']) {
    await fetchWithRetry(`${webUrl}${p}`, undefined, (res) => {
      if (res.status !== 200) return `expected 200, got ${res.status}`;
      const cc = res.headers.get('cache-control') ?? '';
      if (!cc.includes('no-transform')) return `missing no-transform in cache-control: "${cc}"`;
      return null;
    });
  }
  await fetchWithRetry(`${webUrl}/relay/evil/x`, { method: 'POST' }, (res) => (res.status === 404 ? null : `expected 404, got ${res.status}`));
  await fetchWithRetry(`${webUrl}/relay/anthropic/models`, { method: 'POST', headers: { origin: 'https://example.com' } }, (res) =>
    res.status === 403 ? null : `expected 403, got ${res.status}`,
  );
  console.log(`smoke ok: Web stage/engine headers and relay origin guard (${webUrl})`);
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const { values } = parseArgs({
    args: rest,
    options: {
      'dry-run': { type: 'boolean', default: false },
      'require-config': { type: 'boolean', default: false },
      'skip-studio': { type: 'boolean', default: false },
      'skip-web': { type: 'boolean', default: false },
      'allow-rollback': { type: 'boolean', default: false },
      sha: { type: 'string' },
      'target-sha': { type: 'string' },
      trigger: { type: 'string', default: 'workflow_dispatch' },
      'hub-url': { type: 'string', default: process.env.MOGA_UAT_HUB_URL || UAT_HUB_URL },
      'web-url': { type: 'string', default: process.env.MOGA_UAT_WEB_URL || UAT_WEB_URL },
    },
  });

  switch (cmd) {
    case 'check-stale':
      return cmdCheckStale({
        targetSha: values['target-sha'] ?? values.sha ?? '',
        hubUrl: values['hub-url']!,
        webUrl: values['web-url']!,
        skipWeb: !!values['skip-web'],
        trigger: values.trigger === 'workflow_run' ? 'workflow_run' : 'workflow_dispatch',
        allowRollback: !!values['allow-rollback'],
      });
    case 'migrate-hub':
      return cmdMigrateHub(!!values['dry-run'], !!values['require-config']);
    case 'deploy-hub':
      return cmdDeployHub(!!values['dry-run'], values.sha);
    case 'build-web':
      return cmdBuildWeb(values['hub-url']!, !!values['skip-studio']);
    case 'deploy-web':
      return cmdDeployWeb(!!values['dry-run'], values['hub-url']!, values.sha);
    case 'smoke':
      return cmdSmoke({ hubUrl: values['hub-url']!, webUrl: values['web-url']!, sha: values.sha, skipWeb: !!values['skip-web'] });
    default:
      throw new Error(`Unknown uat-deploy command: "${cmd ?? ''}". Expected check-stale | migrate-hub | deploy-hub | build-web | deploy-web | smoke.`);
  }
}

await main();
