// Who the Hub's requests come from, counted to see what each surface costs (scripts/infra-cost.ts --surfaces,
// docs/decisions/hub.md#usage): one data point per request in Workers Analytics Engine, which is free at this volume and
// keeps 3 months. Nothing that names a person: the surface, the kind of route and the status class only.
import type { Usage } from './base.ts';

/** The surfaces a request can come from: MOGA's own node processes say which (x-moga-surface: the Studio's server,
 * the command line, a local MCP server for an agent); a browser is told apart by the page it came from. */
export function surfaceOf(req: Request): string {
  const u = new URL(req.url);
  if (/^\/(mcp|oauth|\.well-known)(\/|$)/.test(u.pathname)) return 'mcp-remote';
  const said = req.headers.get('x-moga-surface');
  if (said) return `node:${said.replace(/[^a-z-]/g, '').slice(0, 16) || 'other'}`;
  const from = req.headers.get('origin') ?? req.headers.get('referer') ?? '';
  if (/^https:\/\/(uat-)?app\.trymoga\.app/.test(from)) return 'web-app';
  if (/^https:\/\/(www\.)?(trymoga\.app|motioncn\.dev)/.test(from)) return 'site';
  if (/^\/(r|m|t)\/|^\/(cli\.tgz|llms\.txt)$/.test(u.pathname)) return 'registry';
  if ((req.headers.get('user-agent') ?? '').startsWith('moga')) return 'node:other';
  return from ? 'browser-other' : 'other';
}

/** The route without what names a package, project or person: its first two segments, ids folded away. */
export function routeOf(pathname: string): string {
  const parts = pathname.split('/').filter(Boolean).slice(0, 2);
  // only the API's own words are kept: /v1/<resource>; under /m, /r and the rest the second part is a package or a name
  return '/' + parts.map((p, i) => (i === 0 || (parts[0] === 'v1' && /^[a-z]+(-[a-z]+)*$/.test(p) && p.length <= 24) ? p : ':id')).join('/');
}

export function record(usage: Usage | undefined, req: Request, status: number, ms: number) {
  try {
    const surface = surfaceOf(req);
    usage?.writeDataPoint({
      blobs: [surface, routeOf(new URL(req.url).pathname), `${Math.floor(status / 100)}xx`, req.method],
      doubles: [ms],
      indexes: [surface],
    });
  } catch {
    /* counting never fails a request */
  }
}
