#!/usr/bin/env node
// motioncn: MOGA Hub's motion components and design tokens from any terminal, with no account, no MOGA and no shadcn
// setup (docs/decisions/hub.md#agents). Node 18 or later, nothing to install:
//   npx -y https://hub.trymoga.app/cli.tgz search title
//   npx -y https://hub.trymoga.app/cli.tgz add moga/motion/title-card --react
// It reads the Hub's public routes only (/v1/items, /r/, /t/), so it says what they say. Built into one file by
// scripts/player-package.ts; MOGA_HUB_URL or --hub points it at another Hub.
import fs from 'node:fs';
import path from 'node:path';

const HELP = `motioncn: motion components and design tokens from MOGA Hub, free, no account

  motioncn search [words]          components matching the words (--json for the full list, --limit n)
  motioncn show <name>             a component: what it is, its props, how to install it
  motioncn add <name...>           copy components into this project, with the player and theme they need
      --dir <dir>                  where (default: components.json's components alias, or ./components)
      --react | --remotion         also the React <Motion> or Remotion <MotionClip> glue
      --overwrite                  replace files that are there (default: keep them and say so)
  motioncn tokens [name]           design tokens: m3-expressive (default) or a package's
      --format css|tailwind|json   default css; -o <file> to write it

  <name> is what search prints (moga/motion/title-card, stat-tile), or an install URL.
  --hub <url> or MOGA_HUB_URL: another Hub (default https://hub.trymoga.app)
`;

type Item = {
  name: string;
  type: string;
  title?: string;
  description?: string;
  dependencies?: string[];
  registryDependencies?: string[];
  files: { path: string; target?: string; content?: string }[];
  docs?: string;
  meta?: { moga?: { package?: string; version?: string; license?: string } };
};

const args = process.argv.slice(2);
const flag = (n: string) => {
  const i = args.indexOf(n);
  if (i < 0) return false;
  args.splice(i, 1);
  return true;
};
const option = (n: string, short?: string) => {
  const i = args.findIndex((a) => a === n || a === short);
  if (i < 0) return undefined;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
};

const hub = (option('--hub') ?? process.env.MOGA_HUB_URL ?? 'https://hub.trymoga.app').replace(/\/$/, '');
const json = flag('--json');

/** A name as the path under /r/: an install URL, @scope/name[/tag], or scope/name[/tag]. */
const pathOf = (name: string) => {
  const url = /\/[rm]\/(.+?)\.(json|js)$/.exec(name);
  return (url ? url[1] : name).replace(/^@/, '').replace(/\.json$/, '');
};

async function get(url: string): Promise<Response> {
  const r = await fetch(url, { headers: { 'user-agent': 'motioncn-cli' } });
  if (!r.ok) {
    let why = `${r.status}`;
    try {
      why = ((await r.json()) as { error?: string }).error ?? why;
    } catch {
      // not JSON: the status says it
    }
    throw new Error(`${url}: ${why}`);
  }
  return r;
}

async function search() {
  const limit = Number(option('--limit')) || 20;
  const q = args.slice(1).join(' ');
  const { items } = (await (await get(`${hub}/v1/items?kind=component&limit=${limit}&q=${encodeURIComponent(q)}`)).json()) as {
    items: {
      name: string;
      title?: string;
      description?: string;
      install?: string;
      module?: string;
      package: { name: string; version: string; license?: string };
    }[];
  };
  if (json)
    return console.log(
      JSON.stringify(
        items.map((i) => ({ name: pathOf(i.install ?? i.name), ...i })),
        null,
        2,
      ),
    );
  if (!items.length) return console.log(`nothing matches "${q}"`);
  const rows = items.map((i) => [pathOf(i.install ?? i.name), i.title ?? '', `${i.package.name}@${i.package.version}`, i.package.license ?? '']);
  const w = Math.max(...rows.map((r) => r[0].length));
  for (const [i, r] of rows.entries()) {
    console.log(`${r[0].padEnd(w)}  ${r[1]}  (${r[2]}${r[3] ? `, ${r[3]}` : ''})`);
    const d = items[i].description ?? '';
    if (d) console.log(`${' '.repeat(w)}  ${d.length > 110 ? d.slice(0, 107) + '…' : d}`);
  }
  console.log(`\nmotioncn show <name> for its props; motioncn add <name> to copy it in.`);
}

async function item(name: string): Promise<Item> {
  return (await (await get(/^https?:/.test(name) ? name : `${hub}/r/${pathOf(name)}.json`)).json()) as Item;
}

async function show() {
  const name = args[1];
  if (!name) throw new Error('show <name>');
  const it = await item(name);
  if (json) return console.log(JSON.stringify(it, null, 2));
  const schemaFile = it.files.find((f) => f.path.endsWith('/schema.json'));
  const props = schemaFile?.content ? (JSON.parse(schemaFile.content).properties ?? {}) : {};
  const m = it.meta?.moga;
  console.log(`${it.title ?? it.name}${m ? `  ${m.package}@${m.version}${m.license ? `, ${m.license}` : ''}` : ''}`);
  if (it.description) console.log(`\n${it.description}`);
  const keys = Object.keys(props);
  if (keys.length) {
    console.log('\nprops:');
    for (const k of keys) {
      const p = props[k] as { type?: string; default?: unknown; description?: string };
      console.log(`  ${k}: ${p.type ?? 'any'}${p.default !== undefined ? ` = ${JSON.stringify(p.default)}` : ''}${p.description ? `  ${p.description}` : ''}`);
    }
  }
  if (it.dependencies?.length) console.log(`\nnpm packages: ${it.dependencies.join(', ')}`);
  const p = pathOf(name);
  console.log(`\ninstall:  motioncn add ${p}     (or npx shadcn@latest add ${hub}/r/${p}.json)`);
  console.log(`no build: import X from '${hub}/m/${p}.js'; import preset from '${hub}/m/theme.js'`);
}

/** Where @components/ goes: components.json's components alias under the folder its tsconfig maps @/ to, else ./components. */
function componentsDir(at: string | undefined): string {
  if (at) return path.resolve(at);
  try {
    const cj = JSON.parse(fs.readFileSync('components.json', 'utf8')) as { aliases?: { components?: string } };
    const alias = cj.aliases?.components ?? '@/components';
    if (alias.startsWith('@/')) return path.resolve(fs.existsSync('src') ? 'src' : '.', alias.slice(2));
    return path.resolve(alias);
  } catch {
    return path.resolve(fs.existsSync('src') ? 'src/components' : 'components');
  }
}

async function add() {
  const overwrite = flag('--overwrite');
  const dir = componentsDir(option('--dir'));
  const react = flag('--react'),
    remotion = flag('--remotion');
  const names = args.slice(1);
  if (react) names.push(`${hub}/r/player-react.json`);
  if (remotion) names.push(`${hub}/r/player-remotion.json`);
  if (!names.length) throw new Error('add <name...>');
  // each item and what it brings in, once each
  const seen = new Map<string, Item>();
  const queue = names.map((n) => (/^https?:/.test(n) ? n : `${hub}/r/${pathOf(n)}.json`));
  while (queue.length) {
    const url = queue.shift()!;
    if (seen.has(url)) continue;
    const it = await item(url);
    seen.set(url, it);
    for (const d of it.registryDependencies ?? []) queue.push(/^https?:/.test(d) ? d : `${hub}/r/${d}.json`);
  }
  const deps = new Set<string>();
  let wrote = 0;
  const kept: string[] = [];
  for (const it of seen.values()) {
    for (const d of it.dependencies ?? []) deps.add(d);
    for (const f of it.files) {
      if (f.content === undefined) continue;
      const rel = (f.target ?? f.path).replace(/^@components\//, '').replace(/^~\//, '');
      const to = path.join(dir, rel);
      if (!to.startsWith(dir + path.sep)) throw new Error(`${f.path}: outside ${dir}`);
      if (fs.existsSync(to) && !overwrite) {
        if (fs.readFileSync(to, 'utf8') !== f.content) kept.push(path.relative(process.cwd(), to));
        continue;
      }
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.writeFileSync(to, f.content);
      wrote++;
    }
  }
  console.log(`${wrote} files into ${path.relative(process.cwd(), dir) || '.'}: ${[...seen.values()].map((i) => i.name).join(', ')}`);
  if (kept.length) console.log(`kept as they are (they differ; --overwrite replaces them): ${kept.join(', ')}`);
  if (deps.size) console.log(`npm packages they import: npm i ${[...deps].join(' ')}`);
  for (const it of seen.values()) if (it.docs && it.type === 'registry:component') console.log(`\n${it.docs}`);
}

async function tokens() {
  const fmt = option('--format') ?? 'css';
  const out = option('--out', '-o');
  const name = pathOf(args[1] ?? 'm3-expressive');
  if (!['css', 'tailwind', 'json'].includes(fmt)) throw new Error('--format css, tailwind or json');
  const body = await (await get(`${hub}/t/${name}.${fmt === 'tailwind' ? 'tailwind.css' : fmt}`)).text();
  if (out) {
    fs.writeFileSync(out, body);
    console.log(`wrote ${out}`);
  } else process.stdout.write(body);
}

const commands: Record<string, () => Promise<void>> = { search, show, add, tokens };
const run = commands[args[0] ?? ''];
if (!run || flag('--help') || flag('-h')) {
  process.stdout.write(HELP);
  process.exit(run || !args[0] || args[0] === 'help' ? 0 : 1);
}
run().catch((e: Error) => {
  console.error(`motioncn: ${e.message}`);
  process.exit(1);
});
