import assert from 'node:assert/strict';
import { test } from 'node:test';
import { record, routeOf, surfaceOf } from '../hub/usage.ts';
import { routeOf as webRoute } from '../web/worker.ts';

const req = (p: string, h: Record<string, string> = {}) => new Request(`https://hub.trymoga.app${p}`, { headers: h });

test('the Hub tells each surface apart: remote MCP, MOGA on a computer (by what runs it), the web app, the site, the registry', () => {
  assert.equal(surfaceOf(req('/mcp/projects')), 'mcp-remote');
  assert.equal(surfaceOf(req('/v1/search', { 'x-moga-surface': 'mcp', 'user-agent': 'moga' })), 'node:mcp');
  assert.equal(surfaceOf(req('/v1/search', { 'x-moga-surface': 'cli' })), 'node:cli');
  assert.equal(surfaceOf(req('/v1/search', { 'x-moga-surface': 'http' })), 'node:http');
  assert.equal(surfaceOf(req('/v1/search', { 'user-agent': 'moga' })), 'node:other');
  assert.equal(surfaceOf(req('/v1/search', { origin: 'https://app.trymoga.app' })), 'web-app');
  assert.equal(surfaceOf(req('/v1/search', { origin: 'https://trymoga.app' })), 'site');
  assert.equal(surfaceOf(req('/r/registry.json')), 'registry');
  assert.equal(surfaceOf(req('/v1/search')), 'other');
});

test('a counted route names no package, project or person', () => {
  assert.equal(routeOf('/v1/packages/@acme%2Fthing/1.0.0'), '/v1/packages');
  assert.equal(routeOf('/v1/builds/sha256-abc'), '/v1/builds');
  assert.equal(routeOf('/v1/stage/sha256-abc'), '/v1/stage');
  assert.equal(routeOf('/v1/rooms/p0123456789abcdef'), '/v1/rooms');
  assert.equal(routeOf('/v1/p0123456789abcdef'), '/v1/:id');
  assert.equal(routeOf('/m/acme/button.js'), '/m/:id');
  let point: { blobs: string[] } | undefined;
  record({ writeDataPoint: (p) => void (point = p) }, req('/v1/search', { origin: 'https://app.trymoga.app' }), 404, 3);
  assert.deepEqual(point?.blobs, ['web-app', '/v1/search', '4xx', 'GET']);
  // counting never fails a request
  record(
    {
      writeDataPoint: () => {
        throw new Error('down');
      },
    },
    req('/v1/search'),
    200,
    1,
  );
});

test("the web app's Worker counts what each request was for: a relay by provider, never more", () => {
  assert.equal(webRoute('/relay/anthropic/messages'), 'relay:anthropic');
  assert.equal(webRoute('/relay/nope/x'), 'relay:unknown');
  assert.equal(webRoute('/p/p0123456789/api/ops/track'), 'api:track');
  assert.equal(webRoute('/api/ops/list_projects'), 'api:list_projects');
  assert.equal(webRoute('/p/p0123456789/api/events'), 'api:/events');
  assert.equal(webRoute('/engine-stage'), 'stage');
  assert.equal(webRoute('/'), 'page');
});

test('MOGA on a computer tells the Hub which surface made the call; a tab adds no header of its own', async () => {
  await import('../ops/log-store.ts');
  const { surfaceHeader } = await import('../ops/hub-session.ts');
  const { withScope } = await import('../core/log.ts');
  assert.deepEqual(
    withScope({ surface: 'mcp' }, () => surfaceHeader()),
    { 'x-moga-surface': 'mcp' },
  );
  assert.deepEqual(surfaceHeader(), { 'x-moga-surface': 'node' });
  const g = globalThis as { document?: unknown };
  g.document = {};
  try {
    assert.deepEqual(surfaceHeader(), {});
  } finally {
    delete g.document;
  }
});
