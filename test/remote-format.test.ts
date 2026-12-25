// An agent's operation on a cloud project in an older format (hub/engine/run.ts): a change carries the project's
// conversion to today's format, a read sends nothing, and a project of a newer format is refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmpProject } from './helpers.ts';
import { FORMAT } from '../core/format-version.ts';
import { upgradeProject } from '../core/project-format.ts';
import { applyAll, parseFile, type Files } from '../core/sync-patch.ts';

process.env.MOGA_ENGINE_ROOT = tmpProject();
const { runOn } = await import('../hub/engine/run.ts');

const rel = 'compositions/film.tsx';
const project = (format: string): Files => ({
  'moga.json': { name: 'Launch', format },
  [rel]: parseFile(
    rel,
    `export default (
  <Composition id="film" width={1280} height={720} fps={30} duration={8}>
    <Group id="card" start={1} duration={4}>
      <Rect id="plate" w={200} h={100} x={100} y={200} fill="#6b4f8a" />
      <Rect id="line" w={200} h={4} x={100} y={260} fill="#6b4f8a" />
    </Group>
    <Rect id="dot" w={10} h={10} x={100} y={100} fill="#ffffff" />
  </Composition>
);
`,
  ),
});
const paint = { composition: 'film', elements: ['dot'], label: 'red' };

test('a change to a project of an older format converts it in the same change', async () => {
  const { changes } = await runOn(project('2.0'), 'set_layers', paint);
  const after = project('2.0');
  applyAll(after, changes);
  // what opening it on a computer and making the same edit there gives
  const opened = upgradeProject(project('2.0')).files;
  applyAll(opened, (await runOn(opened, 'set_layers', paint)).changes);
  assert.equal((after['moga.json'] as { format: string }).format, FORMAT);
  assert.deepEqual(after, opened);
  assert.match(JSON.stringify(after[rel]), /red/);
});

test('a read answers in today’s format and changes nothing', async () => {
  const { result, changes } = await runOn(project('2.0'), 'read_item', { kind: 'composition', name: 'film' });
  assert.deepEqual(changes, []);
  assert.doesNotMatch((result as { text: string }).text, /<Group[^>]* start=/);
});

test('a project of a newer format is neither read nor changed', async () => {
  const [now] = FORMAT.split('.').map(Number);
  const newer = () => project(`${now! + 1}.0`);
  await assert.rejects(runOn(newer(), 'set_layers', paint), /newest version/);
  await assert.rejects(runOn(newer(), 'read_item', { kind: 'composition', name: 'film' }), /newest version/);
});
