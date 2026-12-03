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
import { tmpProject } from './helpers.ts';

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
  assert.match(s, /new_composition, then add its elements with patch_composition/);
});

test('a project with compositions names them, with length and size', () => {
  const s = projectNow(new Project(tmpProject()));
  assert.match(s, /^<project-now compositions="\d+" assets="\d+" media="\d+">\n- /);
  assert.match(s, /\n- teaser( "[^"]*")? [\d.]+s 1920x1080\n/);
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
  const t = new Project(tmpProject());
  const on = new Chats(t, REPO).create('deepseek', 'teaser');
  const s = new Chats(t, REPO).compose(on, m);
  assert.match(s, /<composition-now name="teaser"/);
  assert.doesNotMatch(s, /<project-now/);
});
