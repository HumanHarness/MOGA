// MOGA's official sound effects: the media packages @moga/sfx (all of them) and @moga/sfx-<category> (one category each:
// whoosh, swoosh, pop, click, tick, ding, riser, downer, impact, glitch, typewriter, transition) on MOGA Hub's
// Marketplace, made by our own synthesiser (scripts/sfx/, CC0). This builds the sounds (scripts/sfx/build.ts, which also
// writes the listening page out/sfx/index.html), puts them in an empty project with what each is (use sfx, credit
// MOGA, CC0), its words in English and Chinese as its description, and files them by category, then packs every
// package into out/packages; with --publish it sends each to the Hub as MOGA (MOGA_HUB_TOKEN, MOGA's admin token;
// MOGA_HUB_URL for another Hub, `pnpm hub:local` while testing), each sound with a sound to hear on its card.
//   node scripts/sfx-package.ts [--version 1.0.0] [--only <category>] [--skip-build] [--publish]
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createContext } from '../ops/context.ts';
import { REPO } from '../ops/project.ts';
import { newProject } from '../ops/projects.ts';
import { registry } from '../ops/registry.ts';
import { CATEGORIES, type Category } from './sfx/recipe.ts';
import { actAsMoga } from '../ops/hub.ts';

type Sound = { name: string; category: Category; title: { en: string; zh: string }; description: { en: string; zh: string }; tags: string[] };

/** Each package: its name, title and description, and the categories it holds. */
export function packagesOf(only?: Category) {
  const cats = (Object.keys(CATEGORIES) as Category[]).filter((c) => !only || c === only);
  const each = cats.map((c) => ({
    name: `@moga/sfx-${c}`,
    title: `MOGA SFX · ${c[0].toUpperCase()}${c.slice(1)}`,
    description: `MOGA's own ${c} sound effects for motion design, made by MOGA's synthesiser and free to use for anything (CC0).`,
    categories: [c],
  }));
  const all = {
    name: '@moga/sfx',
    title: 'MOGA SFX',
    description: `MOGA's own ${Object.values(CATEGORIES).reduce((a, b) => a + b, 0)} sound effects for motion design: whooshes, pops, clicks, risers, impacts, glitches, transitions and more, free to use for anything (CC0).`,
    categories: cats,
  };
  return only ? each : [all, ...each];
}

/** What a sound says of itself: English, then Chinese, so a search in either language finds it. */
export const wordsOf = (s: Sound) => `${s.description.en} · ${s.description.zh} · ${s.tags.map((t) => `#${t}`).join(' ')}`;

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) await main();

async function main() {
  const arg = (flag: string) => {
    const at = process.argv.indexOf(flag);
    return at > 0 ? process.argv[at + 1] : undefined;
  };
  const version = arg('--version') ?? '1.0.0';
  const only = arg('--only') as Category | undefined;
  if (only && !(only in CATEGORIES)) throw new Error(`--only is one of ${Object.keys(CATEGORIES).join(', ')}`);
  const publish = process.argv.includes('--publish');
  if (publish && !process.env.MOGA_HUB_TOKEN) throw new Error("publishing as @moga/ needs MOGA's admin token in MOGA_HUB_TOKEN");
  if (publish) actAsMoga();

  const out = path.join(REPO, 'out', 'sfx');
  if (!process.argv.includes('--skip-build')) {
    const r = spawnSync(process.execPath, [path.join(REPO, 'scripts', 'sfx', 'build.ts'), ...(only ? ['--only', only] : [])], { stdio: 'inherit' });
    if (r.status) throw new Error('building the sounds failed');
  }
  const sounds = (JSON.parse(fs.readFileSync(path.join(out, 'sounds.json'), 'utf8')) as Sound[]).filter((s) => !only || s.category === only);

  // one project holding every sound, filed by category
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-sfx-'));
  newProject('MOGA SFX', dir);
  const ctx = createContext(dir);
  const run = (name: string, input: Record<string, unknown>) => registry.run(name, input, ctx) as Promise<any>;
  for (const s of sounds) {
    const to = path.join(dir, 'media', ...s.name.split('/'));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(REPO, 'out', ...s.name.split('/')), to);
    await run('set_media_info', {
      media: `media/${s.name}`,
      use: 'sfx',
      credit: { author: 'MOGA', source: 'https://trymoga.app', title: s.title.en, license: 'CC0-1.0' },
    });
    await run('describe', { ref: `media:media/${s.name}`, text: wordsOf(s) });
    // its own tags and that it is a sound effect: what the Marketplace finds it by, and what its package's tags come from
    await run('tag', { items: [{ kind: 'media', name: `media/${s.name}` }], add: ['sound-effect', ...s.tags] });
  }
  for (const c of new Set(sounds.map((s) => s.category)))
    await run('move_to_folder', {
      folder: `MOGA SFX/${c}`,
      items: sounds.filter((s) => s.category === c).map((s) => ({ kind: 'media', name: `media/${s.name}` })),
    });

  for (const pkg of packagesOf(only)) {
    const files = sounds.filter((s) => pkg.categories.includes(s.category)).map((s) => `media/${s.name}`);
    const input = {
      media: true,
      files,
      version,
      name: pkg.name,
      title: pkg.title,
      description: pkg.description,
      license: 'CC0-1.0',
      to: path.join(REPO, 'out', 'packages'),
    };
    const r = await run(publish ? 'hub_publish' : 'pack_media', input);
    console.log(`${publish ? 'published' : 'packed'} ${pkg.name}@${version}: ${files.length} sounds (${r.file})`);
    for (const w of r.warnings ?? []) console.log(`  warning: ${w}`);
  }
  console.log(`listen to them: ${path.join(out, 'index.html')}`);
}
