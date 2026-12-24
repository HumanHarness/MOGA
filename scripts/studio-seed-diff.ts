// A project for the compare tab's play bar (studio/test/compare-ranges.test.tsx): the Tobs example whose latest version,
// one agent commit, moves an entrance later (sub), cuts an element short (url), restyles one (logo) and adds one
// (badge), so the bar lights changed, removed, changed and added stretches. Prints the project's folder.
//   node scripts/studio-seed-diff.ts   then   node scripts/studio-bench.ts --project <dir> --port 8790
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { findElement } from '../core/core.ts';
import type { Doc, Layer } from '../core/types.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-studio-'));
fs.cpSync(path.join(REPO, 'examples/tobs'), dir, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
const ctx = createContext(dir);
const agent = { ...createContext(dir), surface: 'mcp' as const };
await registry.run('set_props', { composition: 'teaser', layer: 'logo', props: { fontSize: 150 } }, ctx);
const badge = { id: 'badge', name: '新标', type: 'text', start: 1.2, end: 2.4, props: { text: 'NEW', x: 960, y: 160, fontSize: 72 } };
// the agent's change: the subtitle's motion, the url's end, the logo's size and a badge in the team, in one change
const doc = structuredClone(ctx.project.get('compositions', 'teaser')) as Doc;
const el = (id: string) => findElement(doc, id)!.el;
el('sub').motion = [{ use: 'rise-soft', at: 1.4 }];
el('url').end = 1.5;
el('logo').props!.fontSize = 190;
el('team').elements!.push(badge as Layer);
await registry.run('put_composition', { name: 'teaser', composition: doc }, agent);
ctx.renderer.close();
agent.renderer.close();
console.log(dir);
process.exit(0);
