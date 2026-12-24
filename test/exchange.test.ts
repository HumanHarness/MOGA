// Moving work between projects: copying a composition with its assets, keeping this project's own assets, knowing
// what came from where and who uses what, and bundles on disk.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { jsonProject } from './helpers.ts';
import { MG } from '../ops/project.ts';
import { frameKeys } from '../ops/frame-keys.ts';
import { bakeFrameKeyer } from '../core/bake-key.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const source = createContext(jsonProject());
const src = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, source);
const opened: { renderer: { close(): Promise<void> | void } }[] = [source];
after(() => Promise.all(opened.map((c) => c.renderer.close())));

test('a composition copied from another project brings its assets, says where it came from, and stays its own', async () => {
  const a = await src('open_project', { dir: source.project.dir });
  const b = await src('new_project', { name: '第二个片子' });
  const dst = createContext(b.dir);
  opened.push(dst);
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, dst);

  // an asset of the same name that differs here stays as it is; the copy gets its own
  dst.project.put('assets', 'title', { type: 'text', props: { text: '我们自己的标题' } });
  const r = await run('import_item', { project: a.id, kind: 'composition', name: 'teaser' });
  assert.equal(r.name, 'teaser');
  assert.equal(r.from.project, a.id);
  assert.ok(r.assets.copied.includes('botCard'));
  // the components its layers draw come with it, with the package they came from
  assert.ok(r.components.includes('m3e-button'));
  assert.ok(fs.existsSync(path.join(b.dir, 'components/m3e-button/component.ts')));
  assert.equal(JSON.parse(fs.readFileSync(path.join(b.dir, 'moga.json'), 'utf8')).packages['m3e-button'].name, '@m3e/button');
  assert.deepEqual(
    r.assets.renamed.find((x: string[]) => x[0] === 'title'),
    ['title', 'title-2'],
  );
  assert.equal(dst.project.get('assets', 'title').props?.text, '我们自己的标题');
  const doc = dst.project.get('compositions', 'teaser');
  assert.equal(doc.meta?.from?.project, a.id);
  const children = MG.nestedNames(doc).flatMap((n) => MG.docLayers(dst.project.get('compositions', n)));
  assert.ok(children.some(({ layer: l }) => l.use === 'title-2'));
  assert.ok(!children.some(({ layer: l }) => l.use === 'title'));
  assert.deepEqual(await run('list_notes', { composition: 'teaser' }), []);
  // it compiles and checks here
  assert.equal((await run('lint', { composition: 'teaser', render: false })).errors, 0);

  // editing the copy leaves the original alone
  await run('set_props', { composition: dst.project.holderOf('logo'), element: 'logo', props: { fontSize: 240 } });
  assert.notEqual(MG.findElement(source.project.get('compositions', 'teaser'), 'logo')!.el.props?.fontSize, 240);

  // the person asks to change the original too: it is written back there as a version of that project's own,
  // with the original's asset names and its own notes
  const notes = await src('list_notes', { composition: 'teaser' });
  // a film here that shows the copy: writing the copy back changes no frame of it (only the version it came from)
  await run('put_composition', {
    name: 'reel',
    composition: { meta: { width: 64, height: 36, fps: 2, duration: 1 }, elements: [{ id: 't', type: 'composition', props: { composition: 'teaser' } }] },
  });
  const keys = () => {
    const c = dst.project.compiled({ composition: 'reel' });
    const ns = Array.from({ length: c.frames }, (_, n) => n);
    return [frameKeys(c, ns, { scale: 1, quality: 90, dir: b.dir }), ns.map(bakeFrameKeyer(c, 'light'))];
  };
  const before = keys();
  const back = await run('update_original', { kind: 'composition', name: 'teaser' });
  assert.deepEqual(keys(), before);
  assert.equal(back.project, a.id);
  const orig = source.project.get('compositions', 'teaser');
  assert.equal(MG.findElement(orig, 'logo')!.el.props?.fontSize, 240);
  assert.ok(MG.docLayers(orig).some(({ layer: l }) => l.use === 'title'));
  assert.ok(!MG.docLayers(orig).some(({ layer: l }) => l.use === 'title-2'));
  assert.equal(orig.meta?.from, undefined);
  assert.deepEqual(await src('list_notes', { composition: 'teaser' }), notes);
  const h = await src('history', {});
  assert.match(h[0].message, /改了原件/);
  assert.equal(dst.project.get('compositions', 'teaser').meta?.from?.version, back.version);

  // importing it again makes a second copy, never overwrites
  assert.equal((await run('import_item', { project: a.id, kind: 'composition', name: 'teaser' })).name, 'teaser-2');

  // the library: everything from every project, and what of the first project the second one uses
  const all = await run('browse', { scope: 'all', kind: ['composition'] });
  assert.ok(all.items.some((x: any) => x.name === 'teaser-slash' && x.project?.id === a.id));
  assert.ok(all.items.some((x: any) => x.name === 'teaser' && x.from?.project === a.id && !x.project));
  const shared = await src('browse', { scope: 'shared' });
  const t = shared.items.find((x: any) => x.kind === 'composition' && x.name === 'teaser');
  assert.deepEqual(t.usedBy.map((u: any) => u.as).sort(), ['teaser', 'teaser-2']);
  assert.ok(shared.items.every((x: any) => x.usedBy?.length));
  await assert.rejects(run('import_item', { kind: 'composition', name: 'teaser' }), /give project/);
});

test('a bundle carries a composition with what it needs to another project', async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bundle-'));
  const e = await src('export_item', { kind: 'composition', name: 'teaser-slash', to: out });
  assert.ok(fs.existsSync(path.join(e.bundle, 'compositions/teaser-slash.json')));
  assert.ok(fs.existsSync(path.join(e.bundle, 'assets/title.json')));
  const dst = createContext((await src('new_project', { name: '第三个' })).dir);
  opened.push(dst);
  const r: any = await registry.run('import_item', { bundle: e.bundle, kind: 'composition', name: 'teaser-slash' }, dst);
  assert.equal(r.name, 'teaser-slash');
  assert.equal(r.from.name, 'teaser-slash');
  assert.ok(dst.project.list('assets').includes('title'));
  await assert.rejects(registry.run('export_item', { kind: 'composition', name: 'teaser-slash', to: out }, source), /exists already/);
});

test('a bundle with no folder given goes to out/exports, and exporting again replaces it', async () => {
  const a = await src('export_item', { kind: 'composition', name: 'teaser-slash' });
  assert.equal(a.bundle, path.join(source.outDir, 'exports', 'teaser-slash.moga'));
  fs.writeFileSync(path.join(a.bundle, 'stale.txt'), 'from before');
  const b = await src('export_item', { kind: 'composition', name: 'teaser-slash' });
  assert.equal(b.bundle, a.bundle);
  assert.ok(fs.existsSync(path.join(b.bundle, 'compositions/teaser-slash.json')));
  assert.ok(!fs.existsSync(path.join(b.bundle, 'stale.txt')));
});

test('a zipped bundle is one file that imports like the folder', async () => {
  const a = await src('export_item', { kind: 'composition', name: 'teaser-slash', zip: true });
  assert.equal(a.bundle, path.join(source.outDir, 'exports', 'teaser-slash.moga.zip'));
  assert.ok(fs.statSync(a.bundle).isFile());
  assert.equal(a.bytes, fs.statSync(a.bundle).size);
  // exporting again replaces it in out/exports
  await src('export_item', { kind: 'composition', name: 'teaser-slash', zip: true });
  const dst = createContext((await src('new_project', { name: '从 zip 来' })).dir);
  opened.push(dst);
  const r: any = await registry.run('import_item', { bundle: a.bundle }, dst);
  assert.equal(r.name, 'teaser-slash');
  assert.equal(r.from.name, 'teaser-slash');
  assert.ok(dst.project.list('assets').includes('title'));
  // dropped on the library as bytes (the web version has no path to it), it comes in the same way
  const web = createContext((await src('new_project', { name: '从网页拖进来' })).dir);
  opened.push(web);
  const data = fs.readFileSync(a.bundle).toString('base64');
  const f: any = await registry.run('import_file', { name: 'teaser-slash.moga.zip', data }, web);
  assert.deepEqual(f, { kind: 'composition', name: 'teaser-slash', path: 'compositions/teaser-slash.json' });
  assert.ok(web.project.list('compositions').includes('teaser-slash'));
  assert.ok(web.project.list('assets').includes('title'));
});

test('a bundle carries the media, translations, project tokens and motion presets a composition needs, and nothing more', async () => {
  // a composition that shows a picture, colours a layer with the project's own token, says something translated and
  // moves with a preset only this project's taste defines
  const p = source.project;
  fs.mkdirSync(path.join(p.dir, 'media'), { recursive: true });
  fs.writeFileSync(path.join(p.dir, 'media/poster.webp'), 'picture');
  fs.writeFileSync(path.join(p.dir, 'media/unused.webp'), 'not this one');
  fs.writeFileSync(
    path.join(p.dir, 'brand.json'),
    JSON.stringify({
      brand: { ink: { $type: 'color', $value: '{brand.base}' }, base: { $type: 'color', $value: '#123456' }, spare: { $type: 'color', $value: '#000000' } },
    }),
  );
  const cfg = JSON.parse(fs.readFileSync(path.join(p.dir, 'moga.json'), 'utf8'));
  fs.writeFileSync(path.join(p.dir, 'moga.json'), JSON.stringify({ ...cfg, tokens: 'brand.json' }));
  p.config.tokens = 'brand.json';
  p.putMessages('en', { ...p.messages('en'), 海报: 'Poster' });
  p.put('compositions', 'poster', {
    meta: { fps: 30, width: 1920, height: 1080 },
    scenes: [
      {
        id: 'a',
        start: 0,
        end: 2,
        background: '{brand.ink}',
        layers: [
          { id: 'pic', type: 'image', props: { src: '/media/poster.webp', x: 960, y: 540, w: 800, h: 600 } },
          { id: 'cap', type: 'text', props: { text: '海报', x: 960, y: 980 }, motion: [{ use: 'focus', at: 0.2 }] },
        ],
      },
    ],
  });
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bundle-'));
  const e = await src('export_item', { kind: 'composition', name: 'poster', to: out });
  assert.deepEqual(e.media, ['media/poster.webp']);
  assert.ok(fs.existsSync(path.join(e.bundle, 'media/poster.webp')));
  assert.ok(!fs.existsSync(path.join(e.bundle, 'media/unused.webp')));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(e.bundle, 'locales/en.json'), 'utf8')), { 海报: 'Poster' });
  assert.deepEqual(e.tokens.sort(), ['brand.base', 'brand.ink']);
  assert.deepEqual(e.presets, ['focus']);

  // someone else imports it by the bundle alone
  const dst = createContext((await src('new_project', { name: '别人的工程' })).dir);
  opened.push(dst);
  dst.project.putMessages('en', { 别的: 'Other' });
  const r: any = await registry.run('import_item', { bundle: e.bundle }, dst);
  assert.equal(r.name, 'poster');
  assert.deepEqual(r.media, ['media/poster.webp']);
  assert.equal(fs.readFileSync(path.join(dst.project.dir, 'media/poster.webp'), 'utf8'), 'picture');
  assert.deepEqual(r.strings, { en: 1 });
  assert.deepEqual(dst.project.messages('en'), { 别的: 'Other', 海报: 'Poster' });
  assert.deepEqual(r.tokens.sort(), ['brand.base', 'brand.ink']);
  assert.equal(dst.project.config.tokens, 'tokens.json');
  assert.equal(MG.flattenTokens(dst.project.tokens())['brand.ink']?.value, '{brand.base}');
  assert.equal(MG.flattenTokens(dst.project.tokens())['brand.base']?.value, '#123456');
  assert.equal(MG.flattenTokens(dst.project.tokens())['brand.spare'], undefined);
  assert.ok(dst.project.get('compositions', 'poster').motion?.focus);
  assert.deepEqual(r.warnings, []);
  // it reads the same there: no unknown preset, no missing token, English without gaps
  const lint: any = await registry.run('lint', { composition: 'poster', render: false, lang: 'en' }, dst);
  assert.ok(!lint.issues.some((d: { rule: string }) => /unknown-preset|token\/|i18n\/missing/.test(d.rule)), JSON.stringify(lint.issues));
});

test('a taste travels: whole into a project without one, and only what is missing into one that has its own', async () => {
  // a rule learned from feedback, with the cases it came from
  const rule = {
    id: 'big-headlines',
    feature: 'text.size',
    min: 64,
    severity: 'warn',
    cases: [
      { id: 'c1', verdict: 'bad', value: 40 },
      { id: 'c2', verdict: 'good', value: 96 },
    ],
  };
  await src('accept_rule', { rule });
  // and a rule file people wrote beside TASTE.md
  fs.mkdirSync(path.join(source.project.dir, 'rules'), { recursive: true });
  fs.writeFileSync(path.join(source.project.dir, 'rules/voice.md'), '# Voice\n\nSecond person, one claim per scene.\n');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-taste-'));
  const e = await src('export_item', { kind: 'taste', to: out });
  assert.equal(path.basename(e.bundle), 'taste.moga');
  assert.ok(e.rules.includes('big-headlines'));
  assert.ok(e.presets.includes('type-on'));
  assert.deepEqual(e.docs, ['voice.md']);

  // a project with no taste of its own takes it whole
  const fresh = createContext((await src('new_project', { name: '没有品味的' })).dir);
  opened.push(fresh);
  const a: any = await registry.run('import_item', { bundle: e.bundle }, fresh);
  assert.equal(a.created, true);
  assert.deepEqual(a.docs, ['voice.md']);
  assert.ok(fs.readFileSync(path.join(fresh.project.dir, 'rules/voice.md'), 'utf8').includes('one claim per scene'));
  assert.equal(fs.readFileSync(path.join(fresh.project.dir, 'TASTE.md'), 'utf8'), fs.readFileSync(path.join(source.project.dir, 'TASTE.md'), 'utf8'));

  // a project with its own taste keeps what it says and gains what it lacks
  const own = createContext((await src('new_project', { name: '有自己品味的' })).dir);
  opened.push(own);
  fs.writeFileSync(
    path.join(own.project.dir, 'TASTE.md'),
    '---\nextends: m3-expressive\nseed: forest-green\nmotion:\n  presets:\n    caret:\n      role: progress\n      steps:\n        - { prop: opacity, from: 0, to: 1, dur: 0.5 }\n---\nOur own words.\n',
  );
  fs.mkdirSync(path.join(own.project.dir, 'rules'), { recursive: true });
  fs.writeFileSync(path.join(own.project.dir, 'rules/voice.md'), '# Our voice\n');
  const b: any = await registry.run('import_item', { bundle: e.bundle, kind: 'taste' }, own);
  assert.deepEqual(b.docs, []);
  assert.equal(fs.readFileSync(path.join(own.project.dir, 'rules/voice.md'), 'utf8'), '# Our voice\n');
  assert.ok(b.warnings.some((w: string) => w.includes('rules/voice.md')));
  assert.equal(b.created, false);
  assert.ok(b.rules.includes('big-headlines'));
  assert.ok(b.presets.includes('type-on'));
  assert.ok(!b.presets.includes('caret'));
  assert.ok(b.warnings.some((w: string) => w.includes('caret')));
  assert.ok(b.warnings.some((w: string) => w.includes('seed')));
  const t: any = await registry.run('taste', {}, own);
  assert.equal(t.seed, 'forest-green');
  assert.ok(t.rules.some((r: { id: string; cases?: unknown[] }) => r.id === 'big-headlines' && r.cases?.length === 2));
  assert.equal(own.project.taste().motion.caret.steps[0].prop, 'opacity');
  assert.ok(t.motion['type-on']);
  assert.deepEqual(t.diagnostics, []);
  const text = fs.readFileSync(path.join(own.project.dir, 'TASTE.md'), 'utf8');
  assert.ok(text.includes('Our own words.'));
  assert.ok(text.includes('## 来自「Tobs」的品味'));
  // importing again adds nothing twice
  const c: any = await registry.run('import_item', { bundle: e.bundle }, own);
  assert.deepEqual([c.rules, c.presets], [[], []]);
  assert.equal(fs.readFileSync(path.join(own.project.dir, 'TASTE.md'), 'utf8').split('## 来自「Tobs」的品味').length, 2);
  // straight from the other project on this computer, too
  const d: any = await registry.run('import_item', { project: (await src('open_project', { dir: source.project.dir })).id, kind: 'taste' }, fresh);
  assert.deepEqual(d.rules, []);
});
