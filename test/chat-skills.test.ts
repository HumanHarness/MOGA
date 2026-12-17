// The skills and guides every project has, as the Studio's agent is told them and reads them (agent/chat.ts skills,
// lookup skill:<name>). Split from chat.test.ts, which drives whole turns against a stand-in model service.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { REPO, tmpProject } from './helpers.ts';

// any, as in chat.test.ts: the tests read the agent's private parts
const ctxRef: any = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctxRef);

test('skills are listed from skills/', async () => {
  const names = (await run('list_skills', {})).map((s: any) => s.name);
  for (const n of ['mark', 'fix-notes', 'reuse', 'lesson']) assert.ok(names.includes(n), n);
});

test('a running chat sees built-in skill edits, project overrides and removals', async (t) => {
  const { Chats } = await import('../agent/chat.ts');
  const { Project } = await import('../ops/project.ts');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-skill-edits-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const project = path.join(dir, 'project');
  const shipped = path.join(dir, 'skills', 'cards', 'SKILL.md');
  const local = path.join(project, 'skills', 'cards', 'SKILL.md');
  fs.mkdirSync(path.dirname(shipped), { recursive: true });
  fs.writeFileSync(path.join(dir, 'skills', 'README.md'), 'Index');
  fs.mkdirSync(path.dirname(local), { recursive: true });
  fs.writeFileSync(path.join(project, 'moga.json'), '{}');
  const chats = new Chats(new Project(project), dir);
  fs.writeFileSync(shipped, 'Original');
  assert.equal(chats.skills()[0].body, 'Original');
  fs.writeFileSync(shipped, 'Updated instructions');
  assert.equal(chats.skills()[0].body, 'Updated instructions');
  fs.writeFileSync(local, 'Local');
  assert.deepEqual(
    chats.skills().map((s) => s.body),
    ['Local'],
  );
  fs.unlinkSync(local);
  assert.equal(chats.skills()[0].body, 'Updated instructions');
  fs.unlinkSync(shipped);
  assert.deepEqual(chats.skills(), []);
});

test('every project has the guides: the agent is told them on every turn and reads one whole with lookup', async () => {
  const chats = ctxRef.chats;
  const guides = chats
    .skills()
    .filter((s: any) => s.kind === 'guide')
    .map((s: any) => s.name);
  for (const n of ['brief', 'three-d', 'explainer', 'promo']) assert.ok(guides.includes(n), n);
  // a skill that is not a guide is still only /name
  assert.equal(chats.skills().find((s: any) => s.name === 'mark').kind, undefined);
  const system = chats.system(chats.create('deepseek'));
  assert.match(system, /run lookup \{ ref: \["skill:<name>"/);
  assert.match(system, /^- three-d: Any 3D in a film/m);
  assert.doesNotMatch(system, /^- mark:/m);
  const r = await run('lookup', { ref: 'skill:three-d' });
  const body = (Array.isArray(r) ? r[0] : r).detail.body as string;
  assert.ok(body.length > 4000 && !body.includes('more characters)'), 'a guide is read whole');
  assert.match(body, /import \* as THREE from 'three'/);
});

test('extract-taste is a guide, and {skill_dir} in a skill names its own folder so it runs the scripts beside it', () => {
  const s = ctxRef.chats.skills().find((x: any) => x.name === 'extract-taste');
  assert.equal(s.kind, 'guide');
  const dir = path.join(REPO, 'skills', 'extract-taste');
  assert.ok(s.body.includes(`node ${dir}/measure.mjs`) && !s.body.includes('{skill_dir}'));
  assert.ok(fs.existsSync(path.join(dir, 'measure.mjs')) && fs.existsSync(path.join(dir, 'canvas', 'canvas.js')));
  assert.match(s.body, /## 7\. Write into MOGA/);
});

test('filming-software is a guide; its companions are skills it reads', () => {
  const all = ctxRef.chats.skills();
  assert.equal(all.find((x: any) => x.name === 'filming-software').kind, 'guide');
  for (const n of ['photographing-software', 'device-frames']) {
    const s = all.find((x: any) => x.name === n);
    assert.ok(s && s.kind === undefined && s.description.length > 40, n);
  }
});
