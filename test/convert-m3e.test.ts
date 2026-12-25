// MOGA's <m3e-…> components converted each in a project with no other of them, as the Hub previews and a person imports
// one: each carries the sizes, colours and icons they share, and what an element leaves out is its schema's default.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Project } from '../ops/project.ts';
import { convertProject } from '../ops/registry/convert-project.ts';
import { tmpProject } from './helpers.ts';

const SAMPLE = path.resolve(import.meta.dirname, '../examples/sample/components');

for (const tag of fs.readdirSync(SAMPLE).filter((t) => t.startsWith('m3e-')))
  test(`<${tag}> converts by itself, with its defaults`, async (t) => {
    const dir = tmpProject();
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    fs.rmSync(path.join(dir, 'components'), { recursive: true, force: true });
    fs.cpSync(path.join(SAMPLE, tag), path.join(dir, 'components', tag), { recursive: true });
    const doc = { version: 2, meta: { width: 640, height: 360, fps: 30, duration: 1 } };
    const element = { id: 'one', type: 'component', start: 0, end: 1, props: { tag, x: 320, y: 180 } };
    fs.writeFileSync(path.join(dir, 'compositions/only.json'), JSON.stringify({ ...doc, elements: [element] }));
    const r = await convertProject({ project: new Project(dir) }, {});
    const only = r.converted.find((c) => c.composition === 'only')!;
    assert.deepEqual(only.missing, []);
    const text = fs.readFileSync(path.join(dir, 'compositions/only.tsx'), 'utf8');
    const schema = JSON.parse(fs.readFileSync(path.join(SAMPLE, tag, 'schema.json'), 'utf8')) as { properties: Record<string, { default?: unknown }> };
    const label = schema.properties.label?.default;
    if (typeof label === 'string' && label) assert.ok(text.includes(label), `its label, ${label}`);
  });
