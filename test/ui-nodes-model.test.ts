// The TSX panels' monkey (scripts/ui-fuzz.ts --nodes, docs/decisions/nodes.md TB15) checked without a browser: its
// 200-node layer has 200 nodes and compiles with no finding, its project carries both TSX compositions, and every
// testID its actions press is one the Studio still writes, so a rename in the panels breaks this and not a nightly run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { compileTsx } from '../ops/tsx-compile.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { manyNodes, nodesProject } from '../scripts/ui-perf/nodes-project.ts';
import { NODE_ACTIONS } from '../scripts/ui-perf/nodes-model.ts';

const REPO = path.resolve(import.meta.dirname, '..');

test('the layer has the nodes asked for, and the composition compiles with no finding', async () => {
  for (const n of [200, 50]) {
    const layer = parseTsx(manyNodes(n)).root[0]!.children[0]!;
    assert.equal(layer.tag, 'Layer');
    assert.equal(layer.children.length, n);
  }
  const dir = nodesProject();
  assert.ok(fs.existsSync(path.join(dir, 'compositions/layers.tsx')));
  const s = await compileTsx(dir, 'compositions/nodes.tsx');
  assert.deepEqual(s.diagnostics, []);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('every testID the model presses is written by the Studio', () => {
  const model = fs.readFileSync(path.join(REPO, 'scripts/ui-perf/nodes-model.ts'), 'utf8');
  const studio = fs
    .readdirSync(path.join(REPO, 'studio'), { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile() && /\.tsx?$/.test(f.name) && !f.parentPath.includes(`${path.sep}test`) && !f.parentPath.includes('node_modules'))
    .map((f) => fs.readFileSync(path.join(f.parentPath, f.name), 'utf8'))
    .join('\n');
  // the ids and prefixes the model names: 'rail-graph', `open-composition-${…}`, 'graph-node-' …
  const actions = new Set(NODE_ACTIONS.map((a) => a.name));
  const named = new Set([...model.matchAll(/['`]((?:rail|open-composition|tsx|graph)-[a-z-]*)/g)].map((m) => m[1]!).filter((x) => !actions.has(x)));
  assert.ok(named.size > 15, [...named].join(' '));
  // written whole, or built from a prefix (`rail-${id}`, `open-${kind}-${name}`, `graph-node-${id}`, a Segmented's options)
  const writes = (id: string) => {
    const parts = id.replace(/-$/, '').split('-');
    if (studio.includes(`"${id}"`) || studio.includes(`'${id}'`)) return true;
    for (let k = parts.length; k >= 1; k--) {
      const pre = parts.slice(0, k).join('-');
      if (studio.includes(`${pre}-\${`) || studio.includes(`\`${pre}\${`)) return true;
      // a control whose options add their keys to its own testID (a Segmented's `tsx-view` → `tsx-view-code`)
      if (k >= 2 && (studio.includes(`testID="${pre}"`) || studio.includes(`testID={'${pre}'}`))) return true;
    }
    return false;
  };
  for (const id of named) assert.ok(writes(id), `the Studio writes no testID "${id}"`);
});
