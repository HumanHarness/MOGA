// Resolves and guards the MOGA Hub URL used by the web Studio and phone engine page (DP9).
// Production builds default to https://hub.trymoga.app; UAT builds and UAT hosts must explicitly target the UAT Hub
// (VITE_MOGA_HUB_URL, e.g. https://uat-hub.trymoga.app) and refuse any accidental fallback to production Hub.

export const PROD_HUB_URL = 'https://hub.trymoga.app';
export const UAT_HUB_URL = 'https://uat-hub.trymoga.app';
export const UAT_WEB_HOST = 'uat-app.trymoga.app';

const UAT_WORKERS_HOST_RE = /(^|[.-])uat\./i;

export type WebHubConfigInput = {
  /** Build-time VITE_MOGA_HUB_URL (if configured). */
  configuredHubUrl?: string;
  /** Build-time VITE_MOGA_ENV (e.g. 'uat' or 'production'). */
  appEnv?: string;
  /** Current page hostname (location.hostname), if running in a browser. */
  hostname?: string;
};

/** True when a URL points at the production Hub (hub.trymoga.app). */
export function isProdHubUrl(raw: string): boolean {
  try {
    return new URL(raw).hostname.toLowerCase() === 'hub.trymoga.app';
  } catch {
    return false;
  }
}

/** True when the build or runtime host is a UAT environment that must never talk to production Hub. */
export function isUatRuntime(input: Pick<WebHubConfigInput, 'appEnv' | 'hostname'>): boolean {
  if (input.appEnv?.trim().toLowerCase() === 'uat') return true;
  const host = input.hostname?.trim().toLowerCase() ?? '';
  if (!host) return false;
  if (host === UAT_WEB_HOST) return true;
  if (host.startsWith('uat-') && host.endsWith('.trymoga.app')) return true;
  return host.endsWith('.workers.dev') && UAT_WORKERS_HOST_RE.test(host);
}

/** Resolves the Hub URL for the web runtime and throws if a UAT build/host would fall back to production Hub. */
export function resolveWebHubUrl(input: WebHubConfigInput): string {
  const raw = input.configuredHubUrl?.trim();
  const uat = isUatRuntime(input);
  let resolved: string;
  if (raw) {
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      throw new Error(`Invalid VITE_MOGA_HUB_URL: "${raw}"`);
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error(`Invalid VITE_MOGA_HUB_URL protocol: "${parsed.protocol}"`);
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    resolved = cleanPath ? `${parsed.origin}${cleanPath}` : parsed.origin;
  } else {
    if (uat) {
      throw new Error('UAT web build/host is missing VITE_MOGA_HUB_URL; refusing to fall back to production Hub (https://hub.trymoga.app)');
    }
    resolved = PROD_HUB_URL;
  }
  if (uat && isProdHubUrl(resolved)) {
    throw new Error(`UAT web build/host may not target production Hub (${resolved})`);
  }
  return resolved;
}

/** Applies the resolved Hub URL to the runtime global (and process.env where available). */
export function configureWebHub(input: WebHubConfigInput): string {
  const url = resolveWebHubUrl(input);
  const g = globalThis as { process?: { env?: Record<string, string | undefined> }; mogaHubUrl?: string };
  if (g.process?.env) {
    g.process.env.MOGA_HUB_URL = url;
    if (isUatRuntime(input) && g.process.env.MOGA_POSTHOG_KEY === undefined) g.process.env.MOGA_POSTHOG_KEY = '';
  }
  g.mogaHubUrl = url;
  return url;
}
