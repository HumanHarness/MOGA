// Pure UAT deployment config rendering, isolation guards, bundle checks, and stale-deploy ordering.
// Kept side-effect free so unit tests verify every production-isolation guard without touching Cloudflare.
import fs from 'node:fs';
import path from 'node:path';
import { isProdHubUrl, resolveWebHubUrl, UAT_HUB_URL, UAT_WEB_HOST } from '../web/src/hub-config.ts';

export const ACCOUNT_ID = '332e72d480d7cb3e60ee671d3ca0cad0';
export const UAT_HUB_WORKER = 'moga-hub-uat';
export const UAT_WEB_WORKER = 'moga-web-uat';
export const UAT_HUB_RESOURCE = 'moga-hub-uat';
export const UAT_HUB_DOMAIN = 'uat-hub.trymoga.app';
export const UAT_WEB_DOMAIN = UAT_WEB_HOST;
export const UAT_WEB_URL = `https://${UAT_WEB_DOMAIN}`;
export { UAT_HUB_URL };

// Production identifiers that UAT tooling must explicitly refuse to touch.
export const PROD_D1_DATABASE_ID = 'a5731dc9-7f89-473d-8128-cfefaea18faf';
export const PROD_WORKOS_CLIENT_ID = 'client_01M8WK515XZVNF2JTNTP3Z53CR';
export const PROD_HUB_ADMIN_ORG = 'org_01M9615CD6PACQR82AS0C1RZA7';
export const PLACEHOLDER_D1_DATABASE_ID = '00000000-0000-0000-0000-000000000000';

const PROD_HOSTS = new Set(['hub.trymoga.app', 'app.trymoga.app', 'trymoga.app', 'www.trymoga.app', 'download.trymoga.app', 'motioncn.dev']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA_RE = /^[0-9a-f]{40}$/i;
const WORKOS_CLIENT_RE = /^client_[A-Za-z0-9]+$/;
const WORKOS_ORG_RE = /^org_[A-Za-z0-9]+$/;

/** Strips // and /* comments outside JSON strings plus trailing commas so wrangler.uat.jsonc parses cleanly. */
export function parseJsonc<T = Record<string, unknown>>(text: string): T {
  let out = '';
  let inStr = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    const next = text[i + 1];
    if (inStr) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      out += ch;
    } else if (ch === '/' && next === '/') {
      i += 2;
      while (i < text.length && text[i] !== '\n') i++;
      if (i < text.length) out += '\n';
    } else if (ch === '/' && next === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++;
      i++;
    } else {
      out += ch;
    }
  }
  const clean = out.replace(/,\s*([}\]])/g, '$1');
  return JSON.parse(clean) as T;
}

/** Validates that a URL is an HTTPS UAT endpoint and never points at production MOGA hosts. */
export function assertUatUrl(raw: string, label: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    throw new Error(`${label} is not a valid URL: "${raw}"`);
  }
  if (parsed.protocol !== 'https:') throw new Error(`${label} must use https:// (got "${parsed.protocol}")`);
  const host = parsed.hostname.toLowerCase();
  if (PROD_HOSTS.has(host) || isProdHubUrl(parsed.href)) {
    throw new Error(`${label} may not point at production host "${host}"`);
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  return cleanPath ? `${parsed.origin}${cleanPath}` : parsed.origin;
}

type CustomDomainRoute = { pattern?: string; custom_domain?: boolean };

function assertSingleUatCustomDomain(routes: CustomDomainRoute[] | undefined, expectedDomain: string, label: string) {
  if (!Array.isArray(routes) || routes.length !== 1) {
    throw new Error(`${label} must declare exactly one custom domain route (${expectedDomain})`);
  }
  const r = routes[0]!;
  if (r.pattern !== expectedDomain || r.custom_domain !== true) {
    throw new Error(`${label} route must be { pattern: "${expectedDomain}", custom_domain: true } (got ${JSON.stringify(r)})`);
  }
}

export type HubConfig = {
  $schema?: string;
  name: string;
  account_id: string;
  workers_dev?: boolean;
  preview_urls?: boolean;
  keep_vars?: boolean;
  routes?: CustomDomainRoute[];
  d1_databases?: { binding: string; database_name: string; database_id: string; migrations_dir?: string }[];
  r2_buckets?: { binding: string; bucket_name: string }[];
  durable_objects?: { bindings?: { name: string; class_name: string; script_name?: string }[] };
  ratelimits?: { name: string; namespace_id: string; simple?: { limit: number; period: number } }[];
  vars?: Record<string, string>;
  [key: string]: unknown;
};

export type HubRenderOptions = {
  mode: 'dry-run' | 'migrate' | 'deploy';
  d1DatabaseId?: string;
  workosStagingClientId?: string;
  hubAdminOrg?: string;
  deploySha?: string;
};

/** Validates hub/wrangler.uat.jsonc invariants and renders an explicit UAT config with zero production references. */
export function renderHubUatConfig(raw: HubConfig, opts: HubRenderOptions): HubConfig {
  if (raw.name !== UAT_HUB_WORKER) throw new Error(`UAT Hub worker name must be "${UAT_HUB_WORKER}" (got "${raw.name}")`);
  if (raw.account_id !== ACCOUNT_ID) throw new Error(`UAT Hub account_id must be "${ACCOUNT_ID}" (got "${raw.account_id}")`);
  if (raw.workers_dev !== false) throw new Error('UAT Hub config must disable workers_dev (workers_dev: false)');
  if (raw.preview_urls !== false) throw new Error('UAT Hub config must disable preview_urls (preview_urls: false)');
  if (raw.keep_vars !== true) throw new Error('UAT Hub config must set keep_vars: true to preserve Cloudflare-managed test vars');
  assertSingleUatCustomDomain(raw.routes, UAT_HUB_DOMAIN, 'UAT Hub');

  const d1 = raw.d1_databases;
  if (!Array.isArray(d1) || d1.length !== 1) throw new Error('UAT Hub config must declare exactly one explicit D1 binding');
  if (d1[0]!.binding !== 'DB' || d1[0]!.database_name !== UAT_HUB_RESOURCE) {
    throw new Error(`UAT Hub D1 binding must be DB -> "${UAT_HUB_RESOURCE}"`);
  }

  const r2 = raw.r2_buckets;
  if (!Array.isArray(r2) || r2.length !== 1 || r2[0]!.binding !== 'BLOBS' || r2[0]!.bucket_name !== UAT_HUB_RESOURCE) {
    throw new Error(`UAT Hub R2 binding must be BLOBS -> "${UAT_HUB_RESOURCE}"`);
  }

  const dos = raw.durable_objects?.bindings ?? [];
  if (dos.length < 3 || dos.some((b) => b.script_name)) {
    throw new Error('UAT Hub Durable Objects must be owned per-Worker (no cross-script script_name)');
  }
  for (const rl of raw.ratelimits ?? []) {
    if (rl.namespace_id === '1002' || rl.namespace_id === '1003') {
      throw new Error(`UAT Hub rate limit namespace_id "${rl.namespace_id}" collides with production`);
    }
  }

  const suppliedD1 = opts.d1DatabaseId?.trim() ?? '';
  let databaseId: string;
  if (suppliedD1) {
    if (!UUID_RE.test(suppliedD1)) throw new Error(`MOGA_UAT_D1_DATABASE_ID must be a UUID (got "${suppliedD1}")`);
    if (suppliedD1.toLowerCase() === PROD_D1_DATABASE_ID) {
      throw new Error('Refusing to use production D1 database_id for UAT');
    }
    if (opts.mode !== 'dry-run' && suppliedD1 === PLACEHOLDER_D1_DATABASE_ID) {
      throw new Error('MOGA_UAT_D1_DATABASE_ID cannot be the all-zero dry-run placeholder for remote migrate/deploy');
    }
    databaseId = suppliedD1;
  } else if (opts.mode === 'dry-run') {
    databaseId = PLACEHOLDER_D1_DATABASE_ID;
  } else {
    throw new Error(`MOGA_UAT_D1_DATABASE_ID is required for UAT Hub ${opts.mode} (explicit D1 binding; no implicit provisioning)`);
  }

  const vars: Record<string, string> = { ...raw.vars, MOGA_ENV: 'uat' };
  if (vars.WORKOS_CLIENT_ID === PROD_WORKOS_CLIENT_ID) {
    throw new Error('UAT Hub config must not contain production WORKOS_CLIENT_ID');
  }
  if (vars.HUB_ADMIN_ORG === PROD_HUB_ADMIN_ORG) {
    throw new Error('UAT Hub config must not contain production HUB_ADMIN_ORG');
  }

  const clientId = opts.workosStagingClientId?.trim() ?? '';
  if (clientId) {
    if (!WORKOS_CLIENT_RE.test(clientId)) throw new Error(`WORKOS_STAGING_CLIENT_ID must match client_... (got "${clientId}")`);
    if (clientId === PROD_WORKOS_CLIENT_ID) throw new Error('Refusing to use production WORKOS_CLIENT_ID in UAT');
    vars.WORKOS_CLIENT_ID = clientId;
  } else if (opts.mode === 'deploy') {
    throw new Error('WORKOS_STAGING_CLIENT_ID is required for UAT Hub deploy');
  }

  const adminOrg = opts.hubAdminOrg?.trim() ?? '';
  if (adminOrg) {
    if (!WORKOS_ORG_RE.test(adminOrg)) throw new Error(`WORKOS_STAGING_ADMIN_ORG must match org_... (got "${adminOrg}")`);
    if (adminOrg === PROD_HUB_ADMIN_ORG) throw new Error('Refusing to use production HUB_ADMIN_ORG in UAT');
    vars.HUB_ADMIN_ORG = adminOrg;
  }

  if (opts.deploySha) {
    if (!SHA_RE.test(opts.deploySha)) throw new Error(`Invalid deploy SHA: "${opts.deploySha}"`);
    vars.MOGA_DEPLOY_SHA = opts.deploySha.toLowerCase();
  }

  return {
    ...raw,
    d1_databases: [{ ...d1[0]!, database_id: databaseId }],
    vars,
  };
}

export type WebConfig = {
  $schema?: string;
  name: string;
  account_id: string;
  workers_dev?: boolean;
  preview_urls?: boolean;
  keep_vars?: boolean;
  routes?: CustomDomainRoute[];
  vars?: Record<string, string>;
  [key: string]: unknown;
};

export type WebRenderOptions = {
  hubUrl?: string;
  deploySha?: string;
};

/** Validates web/wrangler.uat.jsonc invariants and renders an explicit UAT Web config. */
export function renderWebUatConfig(raw: WebConfig, opts: WebRenderOptions = {}): WebConfig {
  if (raw.name !== UAT_WEB_WORKER) throw new Error(`UAT Web worker name must be "${UAT_WEB_WORKER}" (got "${raw.name}")`);
  if (raw.account_id !== ACCOUNT_ID) throw new Error(`UAT Web account_id must be "${ACCOUNT_ID}" (got "${raw.account_id}")`);
  if (raw.workers_dev !== false) throw new Error('UAT Web config must disable workers_dev (workers_dev: false)');
  if (raw.preview_urls !== false) throw new Error('UAT Web config must disable preview_urls (preview_urls: false)');
  if (raw.keep_vars !== true) throw new Error('UAT Web config must set keep_vars: true');
  assertSingleUatCustomDomain(raw.routes, UAT_WEB_DOMAIN, 'UAT Web');

  const hubUrl = assertUatUrl(opts.hubUrl?.trim() || raw.vars?.MOGA_HUB_URL || UAT_HUB_URL, 'UAT MOGA_HUB_URL');
  resolveWebHubUrl({ configuredHubUrl: hubUrl, appEnv: 'uat', hostname: UAT_WEB_HOST });

  const vars: Record<string, string> = { ...raw.vars, MOGA_ENV: 'uat', MOGA_HUB_URL: hubUrl };
  if (opts.deploySha) {
    if (!SHA_RE.test(opts.deploySha)) throw new Error(`Invalid deploy SHA: "${opts.deploySha}"`);
    vars.MOGA_DEPLOY_SHA = opts.deploySha.toLowerCase();
  }
  return { ...raw, vars };
}

/** Verifies that a built web/dist directory is wired to the expected UAT Hub URL and includes the prod-fallback guard. */
export function verifyUatWebDist(distDir: string, expectedHubUrl: string): { bootScript: string; checkedFiles: number } {
  const hubUrl = assertUatUrl(expectedHubUrl, 'expectedHubUrl');
  for (const required of ['index.html', 'stage.html', 'engine.html', 'sw.js']) {
    const p = path.join(distDir, required);
    if (!fs.existsSync(p)) throw new Error(`UAT web build is missing ${required} in ${distDir}`);
  }
  const html = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');
  const bootMatch = /<script type="module" src="(\/assets\/boot-[^"]+\.js)"><\/script>/.exec(html);
  if (!bootMatch) throw new Error('UAT web build index.html does not reference a built /assets/boot-*.js script');
  const bootScript = bootMatch[1]!;

  const assetsDir = path.join(distDir, 'assets');
  const jsFiles = fs.existsSync(assetsDir) ? fs.readdirSync(assetsDir).filter((f) => f.endsWith('.js')) : [];
  if (!jsFiles.length) throw new Error(`UAT web build has no JS bundles in ${assetsDir}`);

  let sawHubUrl = false;
  let sawGuard = false;
  for (const f of jsFiles) {
    const body = fs.readFileSync(path.join(assetsDir, f), 'utf8');
    if (body.includes(hubUrl)) sawHubUrl = true;
    if (body.includes('refusing to fall back to production Hub')) sawGuard = true;
  }
  if (!sawHubUrl) {
    throw new Error(`UAT web build in ${distDir} does not embed UAT Hub URL "${hubUrl}"`);
  }
  if (!sawGuard) {
    throw new Error(`UAT web build in ${distDir} is missing the production-fallback guard`);
  }
  return { bootScript, checkedFiles: jsFiles.length };
}

export type DeployDecision = 'deploy' | 'skip-duplicate' | 'skip-stale' | 'refuse-rollback';

/** Prevents a delayed stale workflow_run from rolling back a newer UAT deployment on main. */
export function decideDeployOrder(input: {
  liveSha: string | null;
  webIsCurrent: boolean;
  targetSha: string;
  isTargetAncestorOfLive: boolean;
  trigger: 'workflow_run' | 'workflow_dispatch';
  allowRollback: boolean;
}): DeployDecision {
  const live = input.liveSha?.trim().toLowerCase() ?? '';
  const target = input.targetSha.trim().toLowerCase();
  if (!live || !SHA_RE.test(live)) return 'deploy';
  if (live === target) return input.trigger === 'workflow_run' && input.webIsCurrent ? 'skip-duplicate' : 'deploy';
  if (input.isTargetAncestorOfLive) {
    if (input.trigger === 'workflow_dispatch' && input.allowRollback) return 'deploy';
    return input.trigger === 'workflow_run' ? 'skip-stale' : 'refuse-rollback';
  }
  return 'deploy';
}
