// A TSX composition in the project's other languages (issue #2242): its words drawn as locales/<lang>.json translates
// them, listed and checked like a JSON composition's, and kept when a JSON project is converted.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { carried } from '../core/i18n.ts';
import { createContext, type Context } from '../ops/context.ts';
import { engineBinary } from '../ops/engine-render.ts';
import { tsxPreview } from '../ops/engine-preview.ts';
import { registry } from '../ops/registry.ts';
import { compileTsx, tsxBoxesAt } from '../ops/tsx-compile.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { tmpProject } from './helpers.ts';
import { random } from './monkey/project.ts';

const opened: Context[] = [];
after(() => Promise.all(opened.map((c) => c.renderer.close())));

function project(files: Record<string, string>) {
  const dir = tmpProject('components');
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), text);
  }
  const ctx = createContext(dir);
  opened.push(ctx);
  return { dir, ctx, op: (name: string, input: object) => registry.run(name, input, ctx) as Promise<any> };
}

type Films = { title: string; label: string; items: string[] };
/** A film with words of its own, a component's label and list, and what no person reads: a name in the same words. */
const film = ({ title, label, items }: Films, name = 'Hello') => `import Badge from "../components/badge.tsx";

export default (
  <Composition id="film" width={1280} height={720} fps={30} duration={2}>
    <Text id="title" text={${JSON.stringify(title)}} size={48} x={640} y={200} />
    <Badge id="badge" label={${JSON.stringify(label)}} items={${JSON.stringify(items)}} name={${JSON.stringify(name)}} />
  </Composition>
);
`;
const badge = `export const params = {
  label: { type: 'string', default: '', translate: true },
  items: { type: 'list', default: [], translate: true },
  name: { type: 'string', default: '' },
};

export default () => (
  <Group id="all">
    <Text id="label" text={label} size={40} x={640} y={400} />
    <Text id="name" text={name} size={40} x={640} y={460} />
    <Group id="rows">
      {items.map((item, i) => (
        <Text id="row" text={item} size={30} x={640} y={500 + i * 40} />
      ))}
    </Group>
  </Group>
);
`;

test('list_strings and lint find the words of a TSX composition, and put_strings answers them', async () => {
  const { op } = project({
    'compositions/film.tsx': film({ title: 'Hello', label: 'Shared', items: ['One', 'Two'] }, 'code-name'),
    'components/badge.tsx': badge,
  });
  const missing = async () => (await op('list_strings', { lang: 'fr', composition: 'film', missing: true })).map((s: { source: string }) => s.source).sort();
  assert.deepEqual(await missing(), ['Hello', 'One', 'Shared', 'Two'], 'a name nobody reads is not a string to translate');
  await op('put_strings', { lang: 'fr', strings: { Hello: 'Bonjour', One: 'Un', Shared: 'Commun' } });
  assert.deepEqual(await missing(), ['Two']);
  const found = (await op('lint', { composition: 'film', lang: 'fr' })).issues.filter((i: { rule: string }) => i.rule === 'i18n/missing');
  assert.equal(found.length, 1);
  assert.match(found[0].message, /Two/);
  assert.equal(found[0].element, 'badge');
  const own = (await op('lint', { composition: 'film' })).issues;
  assert.ok(!own.some((i: { rule: string }) => i.rule === 'i18n/missing'), 'nothing is missing in the language it is written in');
  await assert.rejects(op('lint', { composition: 'film', lang: 'ja' }), /no translations for "ja"/);
});

test('the preview source names a language only when the version read has translations into it', () => {
  const { dir } = project({
    'compositions/film.tsx': film({ title: 'Hello', label: 'a', items: [] }),
    'components/badge.tsx': badge,
    'locales/fr.json': '{"Hello":"Bonjour"}',
  });
  const read = (gone?: string) => (rel: string) => {
    if (rel === gone) throw new Error(`${rel} is not in this version`);
    return fs.readFileSync(path.join(dir, rel), 'utf8');
  };
  const at = (gone?: string) => tsxPreview(dir, 'compositions/film.tsx', parseTsx, null, read(gone), {}, 'light', 'fr');
  const now = at();
  assert.equal(now.lang, 'fr');
  assert.ok('files' in now && Object.keys(now.files).some((f) => f.endsWith('locales/fr.json')));
  assert.equal(at('locales/fr.json').lang, undefined, 'a version from before the translations is drawn as written');
});

// Random words, translations and edits of both: a film compiled in a language is the film written in it.
const SEEDS = Number(process.env.SEEDS ?? 12);
const STEPS = Number(process.env.STEPS ?? 15);
test(`language monkey: over ${SEEDS} walks a film in a language lays out as the film written in that language`, async () => {
  const WORDS = ['Hello', 'world', 'icon:Home', 'a|b', '"quoted"', 'line one\nline two', '你好，世界', '  spaced ', '{braces}', 'constructor', '100%', ''];
  let translated = 0;
  for (let seed = 1; seed <= SEEDS; seed++) {
    const r = random(seed);
    const pick = <T>(of: T[]): T => of[Math.floor(r() * of.length)]!;
    const { dir, op } = project({ 'components/badge.tsx': badge, 'locales/fr.json': '{}' });
    const said: Record<string, string> = {};
    const words: Films = { title: 'Hello', label: 'world', items: [] };
    const trail: string[] = [];
    for (let step = 0; step < STEPS; step++) {
      const what = pick(['title', 'label', 'items', 'say', 'say', 'forget']);
      if (what === 'items') words.items = Array.from({ length: Math.floor(r() * 4) }, () => pick(WORDS.filter(Boolean)));
      else if (what === 'title' || what === 'label') words[what] = pick(WORDS);
      else {
        const source = pick(WORDS.filter(Boolean));
        const v = what === 'say' ? pick([...WORDS, 'Une phrase bien plus longue']) : null;
        await op('put_strings', { lang: 'fr', strings: { [source]: v } });
        if (v === null) delete said[source];
        else said[source] = v;
      }
      trail.push(`${what} ${JSON.stringify([words, said])}`);
      const why = `seed ${seed}:\n${trail.join('\n')}`;
      const say = (s: string) => (s.trim() && Object.hasOwn(said, s) && said[s]) || s;
      const written = { title: say(words.title), label: say(words.label), items: words.items.map(say) };
      if (JSON.stringify(written) !== JSON.stringify(words)) translated++;
      fs.writeFileSync(path.join(dir, 'compositions/film.tsx'), film(words));
      fs.writeFileSync(path.join(dir, 'compositions/written.tsx'), film(written));
      const drawn = await compileTsx(dir, 'compositions/film.tsx', undefined, 'fr');
      const errors = drawn.diagnostics.filter((d) => d.severity === 'error');
      assert.deepEqual(errors, [], why);
      assert.deepEqual(await tsxBoxesAt(dir, 'compositions/film.tsx', [0, 1], 'fr'), await tsxBoxesAt(dir, 'compositions/written.tsx', [0, 1]), why);
      const missing = new Set((await op('list_strings', { lang: 'fr', composition: 'film', missing: true })).map((s: { source: string }) => s.source));
      const untold = [words.title, words.label, ...words.items].filter((s) => s.trim() && !(Object.hasOwn(said, s) && said[s]));
      assert.deepEqual([...missing].sort(), [...new Set(untold)].sort(), why);
    }
  }
  assert.ok(translated > SEEDS, 'the walks drew translated words');
});

test('translations of words the converter writes otherwise are found again', () => {
  const find = carried({ Home: 'Accueil', Library: 'Bibliothèque', 'one\ntwo': 'un\ndeux', Empty: '' });
  assert.equal(find('home:Home')?.translation, 'home:Accueil');
  assert.equal(find('home|Home|Library')?.translation, 'home|Accueil|Bibliothèque');
  assert.equal(find('["home:Home","Library"]')?.translation, '["home:Accueil","Bibliothèque"]');
  assert.equal(find('one two')?.translation, 'un\ndeux');
  assert.equal(find('home|Home|Nowhere'), undefined, 'half a translation is none');
  assert.equal(find('Empty'), undefined);
});

test('a JSON project with translations is converted with them, and is drawn in each language', async () => {
  const dir = tmpProject('tobs');
  const ctx = createContext(dir);
  opened.push(ctx);
  const op = (name: string, input: object) => registry.run(name, input, ctx) as Promise<any>;
  const before = fs.readFileSync(path.join(dir, 'locales/en.json'), 'utf8');
  const missing = await op('list_strings', { lang: 'en', missing: true });
  const r = await op('convert_project', {});
  assert.deepEqual(await op('list_strings', { lang: 'en', missing: true }), missing);
  assert.deepEqual(r.notes, []);
  const now = JSON.parse(fs.readFileSync(path.join(dir, 'locales/en.json'), 'utf8'));
  for (const [k, v] of Object.entries(JSON.parse(before))) assert.equal(now[k], v, k);
  if (!fs.existsSync(engineBinary())) return;
  const png = async (lang?: string) => {
    const [still] = await op('still', { composition: 'teaser', t: [4], ...(lang ? { lang } : {}) });
    return fs.readFileSync(path.join(dir, still.file));
  };
  const [own, english, named] = [await png(), await png('en'), await png(ctx.project.sourceLang)];
  assert.ok(!own.equals(english), 'the English frame shows other words');
  assert.ok(own.equals(named), 'the source language is the film as written');
});
