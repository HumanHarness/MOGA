// Project links (core/place-link.ts): an address names a project, a tab, a change and a time with the same query keys
// whatever comes before them (the web version, moga://, a public /s/<token>), round-trips, and refuses what is not a
// project, a version or a name; the `link` operation hands an agent the web and desktop links of a change.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parsePlace, placeHref, placeLinks, opensProject } from '../core/place-link.ts';
import { newProject, listProjects } from '../ops/projects.ts';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { servedAt } from '../ops/studio-page.ts';

const CLOUD = 'pjabcdefghijklmnopqrst';
test('node paths and pinned comparisons have unambiguous links', () => {
  const p = { project: CLOUD, tab: { kind: 'composition' as const, name: 'A B' }, element: 'group/twin', attr: 'yaw', t: 0.5 };
  const a = placeLinks(p);
  for (const url of [a.web, a.desktop]) assert.deepEqual(parsePlace(url), p);
  const sources = ['蓝', 'B', 'C', 'D'].map((branch, i) => ({ composition: 'A B', version: 'v' + i, branch }));
  const q = { project: CLOUD, compare: sources, t: 1 };
  assert.deepEqual(parsePlace(placeLinks(q).desktop), q);
  for (const compare of [[sources[0]!], [...sources, sources[0]!], [sources[0]!, sources[0]!], [sources[0]!, { ...sources[1]!, version: 'now' }]])
    assert.equal(parsePlace(placeLinks({ compare }).desktop).compare, undefined);
  assert.equal(parsePlace('moga://open?c=A&element=../escape&attr=yaw').attr, undefined);
});

test('a place round-trips through an address, and other keys stay', () => {
  const p = { project: CLOUD, local: 'p0123456789', tab: { kind: 'composition' as const, name: '片头 intro' }, diff: { from: 'a1', to: 'b2' }, t: 2.5 };
  const href = placeHref('https://app.trymoga.app/?theme=dark', p);
  assert.match(href, /theme=dark/);
  assert.deepEqual(parsePlace(href), p);
  assert.deepEqual(parsePlace(placeHref('moga://open', { local: 'p0123456789', diff: { to: 'mk3x9a' } })), { local: 'p0123456789', diff: { to: 'mk3x9a' } });
  // the same keys after a public share token
  assert.deepEqual(parsePlace('https://app.trymoga.app/s/tok123?c=botCard&t=3'), { tab: { kind: 'composition', name: 'botCard' }, t: 3 });
  // a place written over another leaves none of the old keys behind
  assert.equal(placeHref(href, {}), 'https://app.trymoga.app/?theme=dark');
});

test('what is not a project, a version or a name is left out', () => {
  assert.deepEqual(parsePlace('https://app.trymoga.app/?project=pj1&local=../x&c=&diff=a..b..c&t=-1'), {});
  assert.deepEqual(parsePlace('https://app.trymoga.app/?c=a%0Ab&diff=..'), {});
  assert.deepEqual(parsePlace('not an address'), {});
  assert.deepEqual(parsePlace(null), {});
  assert.equal(opensProject(parsePlace('https://app.trymoga.app/?c=intro')), false);
  assert.equal(opensProject(parsePlace(`https://app.trymoga.app/?project=${CLOUD}`)), true);
});

test('a web link only for a cloud project, without the id that only means something on this computer', () => {
  assert.deepEqual(Object.keys(placeLinks({ local: 'p0123456789' })), ['desktop']);
  const l = placeLinks({ project: CLOUD, local: 'p0123456789', diff: { to: 'v1' } });
  assert.equal(l.web, `https://app.trymoga.app/?project=${CLOUD}&diff=v1`);
  assert.equal(l.desktop, `moga://open?project=${CLOUD}&local=p0123456789&diff=v1`);
});

test('the link operation names this project, remembered as opened, and the change', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-link-'));
  const e = newProject('linked', path.join(dir, 'linked'));
  fs.writeFileSync(path.join(process.env.MOGA_HOME!, 'projects.json'), JSON.stringify({ projects: [] }));
  const ctx = createContext(e.dir);
  const out = (await registry.run('link', { composition: 'main', diff: 'abc123' }, ctx)) as { web?: string; desktop: string };
  assert.equal(out.web, undefined);
  assert.deepEqual(parsePlace(out.desktop), { local: e.id, tab: { kind: 'composition', name: 'main' }, diff: { to: 'abc123' } });
  assert.ok(listProjects().some((x) => x.id === e.id));
});

test('an agent outside MOGA gets the address of the page served here, marked as its own; the desktop app gets none', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-link-browser-'));
  const was = process.env.MOGA_DESKTOP;
  try {
    const project = newProject('served', path.join(home, 'p'));
    const link = (o: object, i: object = {}) =>
      registry.run('link', { composition: 'main', t: 1, ...i }, { ...createContext(project.dir), surface: 'mcp', ...o });
    servedAt('http://127.0.0.1:8790/k/abc/');
    delete process.env.MOGA_DESKTOP;
    const { browser } = (await link({})) as { browser: string };
    assert.ok(browser.startsWith('http://127.0.0.1:8790/k/abc/?'), browser);
    assert.deepEqual(parsePlace(browser), { local: project.id, tab: { kind: 'composition', name: 'main' }, t: 1, outside: true });
    // for a person who edits by hand, the whole Studio instead of the page for looking
    assert.equal(parsePlace(((await link({}, { mode: 'studio' })) as { browser: string }).browser).mode, 'studio');
    // a conversation in MOGA is synced with its project: the address, which holds this computer's key, stays out of it
    const own = (await link({ by: { chat: 'c1', message: 'm1' } })) as { browser?: string };
    assert.equal(own.browser, undefined);
    // a serve found that is the desktop app's: its ffmpeg lies in bin/ beside it
    fs.mkdirSync(path.join(home, 'engine', 'bin'), { recursive: true });
    fs.writeFileSync(path.join(home, 'engine', 'bin', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'), '');
    servedAt('http://127.0.0.1:8790/k/abc/', path.join(home, 'engine', 'moga'));
    assert.equal(((await link({})) as { browser?: string }).browser, undefined);
    servedAt('http://127.0.0.1:8790/k/abc/', path.join(home, 'p'));
    assert.ok(((await link({})) as { browser?: string }).browser);
    process.env.MOGA_DESKTOP = '1';
    assert.equal(((await link({})) as { browser?: string }).browser, undefined);
  } finally {
    if (was === undefined) delete process.env.MOGA_DESKTOP;
    else process.env.MOGA_DESKTOP = was;
    fs.rmSync(home, { recursive: true, force: true });
  }
});
