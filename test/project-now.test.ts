// What a message says of the project when the person is on no composition (agent/project-now.ts): a new project is
// said to be empty, so a first turn does not look, list or search for what is not there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Project } from '../ops/project.ts';
import { Chats } from '../agent/chat.ts';
import { projectNow } from '../agent/project-now.ts';
import { filmProject } from './helpers.ts';

const REPO = path.resolve(import.meta.dirname, '..');

function emptyProject() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-empty-'));
  for (const sub of ['compositions', 'assets', 'media']) fs.mkdirSync(path.join(dir, sub));
  fs.writeFileSync(path.join(dir, 'moga.json'), '{"name":"新项目"}\n');
  return new Project(dir);
}

test('a new project is said to be empty, with nothing to read and where to start', () => {
  const s = projectNow(emptyProject());
  assert.match(s, /^<project-now compositions="0" assets="0" media="0">\nThis project is new and empty: /);
  assert.match(s, /Do not explore it\./);
  assert.match(s, /start it: write compositions\/<name>\.tsx/);
});

test('a project with media but no composition starts with a new TSX file', () => {
  const p = emptyProject();
  fs.writeFileSync(path.join(p.dir, 'media', 'title.png'), '');
  const s = projectNow(p);
  assert.match(s, /media="1"/);
  assert.match(s, /Write compositions\/<name>\.tsx/);
});

test('a new project with only its empty main composition: build there, no new composition, nothing to explore', async () => {
  process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
  const { registry } = await import('../ops/registry.ts');
  const e = (await registry.run('new_project', { name: '新项目', lang: 'zh' }, { surface: 'http' } as never)) as { dir: string };
  const p = new Project(e.dir);
  const s = projectNow(p);
  assert.match(
    s,
    /^<project-now compositions="1" assets="0" media="0">\nThis project is new: its one composition is its main composition, named main \(the person sees its title "主合成"; tools take the name main\)\./,
  );
  // all of it is in the message, so there is nothing to read first
  assert.ok(
    s.includes(
      'this is all of it: {"version":2,"meta":{"title":"主合成","width":1920,"height":1080,"fps":30,"duration":10,"theme":"light","background":"transparent"},"elements":[]}.',
    ),
  );
  // its ground is transparent: the agent knows to give the film one
  assert.match(s, /Its background "transparent" paints nothing behind its elements \(an MP4 shows black there\)/);
  assert.match(s, /do not read, search or look before you build\./);
  assert.match(s, /build it in main: write compositions\/main\.tsx whole with write/);
  assert.match(s, /Do not start another composition\./);
  // once main has an element, or something else is in the project, it is listed as any composition
  const doc = p.get('compositions', 'main') as { elements: unknown[] };
  p.put('compositions', 'main', { ...doc, elements: [{ id: 't', type: 'text', start: 0, end: 1, props: { text: '你好' } }] });
  assert.match(projectNow(p), /\n- main "主合成" 10s 1920x1080\n/);
});

test('a project with compositions names them, with length and size', () => {
  const s = projectNow(new Project(filmProject()));
  assert.match(s, /^<project-now compositions="\d+" assets="\d+" media="\d+">\n- /);
  assert.match(s, /\n- teaser( "[^"]*")? [\d.]+s 1920x1080 \(compositions\/teaser\.tsx\)\n/);
  assert.match(s, /no composition open/);
});

test('a first message on no composition carries <project-now>; on one, the composition instead', () => {
  const p = emptyProject();
  const chats = new Chats(p, REPO);
  const c = chats.create('deepseek');
  const m = { id: 'm1', role: 'user' as const, text: '你好', at: new Date().toISOString() };
  assert.match(chats.compose(c, m), /^<project-now compositions="0"[\s\S]*<\/project-now>\n\n你好$/);
  // replayed history does not say it again
  assert.equal(chats.compose(c, m, true), '你好');
  const t = new Project(filmProject());
  const on = new Chats(t, REPO).create('deepseek', 'teaser');
  const s = new Chats(t, REPO).compose(on, m);
  assert.match(s, /<composition-now name="teaser"/);
  assert.doesNotMatch(s, /<project-now/);
});

test('a new project opened in TSX: its empty main composition is shown as its source, built by writing main.tsx', async () => {
  process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
  const { registry } = await import('../ops/registry.ts');
  const { createContext } = await import('../ops/context.ts');
  const e = (await registry.run('new_project', { name: '新项目', lang: 'zh' }, { surface: 'http' } as never)) as { dir: string };
  const ctx = createContext(e.dir);
  await registry.run('convert_project', {}, ctx);
  const s = projectNow(ctx.project);
  assert.match(
    s,
    /^<project-now compositions="1" assets="0" media="0">\nThis project is new: its one composition is its main composition, named main \(the person sees its title "主合成"; tools take the name main\), in compositions\/main\.tsx\./,
  );
  assert.ok(s.includes(fs.readFileSync(path.join(e.dir, 'compositions', 'main.tsx'), 'utf8').trimEnd()));
  assert.match(s, /Its background "transparent" paints nothing/);
  assert.match(s, /build it in main: write compositions\/main\.tsx whole with write/);
});
