// The project the monkey acts on (test/monkey.test.ts keys, test/monkey-pixels.test.ts pixels): the documents in
// test/monkey/fixture.ts. Its operations run through the real registry, as the Studio and agents run them; they make,
// rename and delete compositions, so the project's compositions are read from its folder each time.
import { seedComponent } from '../helpers.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Doc } from '../../core/types.ts';
import { monkeyHub } from './hub.ts';
import { linkedVideos, sitePage } from './outside-world.ts';
import { createContext } from '../../ops/context.ts';
import { registry } from '../../ops/registry.ts';
import { ASSETS, CHIPS, child, DOT, film, other, PAINTS, PIECES, SCHEMAS, SITES, UPSTREAM_CARD } from './fixture.ts';
import {
  kindOfFile,
  LUTS,
  MEDIA,
  nextStep,
  OUTSIDE,
  ROOT,
  UPSTREAM,
  type Operation,
  type Outside,
  type Past,
  type Rand,
  type State,
  type Step,
} from './catalogue.ts';
import { TEMPLATE } from './asset-ops.ts';
import type { Layer } from '../../core/types.ts';

export function random(seed: number): Rand {
  return () => {
    seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) | 0;
    return ((seed ^ (seed >>> 13)) >>> 0) / 2 ** 32;
  };
}

/** The media files the caller gives, by name under media/: two videos and two pictures, each pair different (the
 * project adds two colour looks, LUTS). */
export type Media = Record<(typeof MEDIA)[number], string | Buffer>;

/** A new project holding the fixture; `media` gives each file's bytes or the file to copy. */
export async function monkeyProject(media: Media) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-monkey-'));
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'monkey' }));
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.mkdirSync(path.join(dir, 'media'));
  const bytes = Object.fromEntries(MEDIA.map((n) => [n, typeof media[n] === 'string' ? fs.readFileSync(media[n]) : media[n]])) as Record<string, Buffer>;
  for (const n of MEDIA) fs.writeFileSync(path.join(dir, 'media', n), bytes[n]!);
  // What import and relink bring in: any file's bytes, by kind.
  for (const [n, text] of Object.entries(LUTS)) {
    fs.mkdirSync(path.dirname(path.join(dir, 'media', n)), { recursive: true });
    fs.writeFileSync(path.join(dir, 'media', n), text);
    bytes[n] = Buffer.from(text);
  }
  const variants = Object.fromEntries(
    (['video', 'image', 'lut'] as const).map((k) => [
      k,
      Object.keys(bytes)
        .filter((n) => kindOfFile(n) === k)
        .map((n) => bytes[n]!.toString('base64')),
    ]),
  ) as State['variants'];
  // what the code element's page loads, the kept site's pieces and picture, and the project's components
  fs.mkdirSync(path.join(dir, 'media', 'lib'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'media', 'lib', 'paint.js'), PAINTS[0]!);
  fs.mkdirSync(path.join(dir, 'sites', 'demo', 'html'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'sites', 'demo', 'img'), { recursive: true });
  PIECES.forEach((p, k) => fs.writeFileSync(path.join(dir, 'sites', 'demo', 'html', k ? `piece${k + 1}.html` : 'piece.html'), p));
  fs.writeFileSync(path.join(dir, 'sites', 'demo', 'img', 'dot.png'), bytes['pic2.png']!);
  // two kept sites with design values: one the film's colours can name, one nothing uses (row 13)
  for (const [name, site] of Object.entries(SITES)) {
    fs.mkdirSync(path.join(dir, 'sites', name), { recursive: true });
    fs.writeFileSync(path.join(dir, 'sites', name, 'site.json'), JSON.stringify(site));
  }
  const ctx = createContext(dir);
  seedComponent(dir, { tag: 'mk-chip', code: CHIPS[0], schema: SCHEMAS[0] });
  seedComponent(dir, { tag: 'mk-dot', code: DOT, schema: SCHEMAS[1] });
  for (const [name, versions] of Object.entries(ASSETS)) await registry.run('put_asset', { name, asset: versions[0] }, ctx);
  await registry.run('put_composition', { name: 'child', composition: child }, ctx);
  await registry.run('put_composition', { name: 'other', composition: other }, ctx);
  await registry.run('put_composition', { name: ROOT, composition: film }, ctx);
  // A clip template (a second of child) and the bundles import_item brings in, written outside the project.
  const example = (await registry.run(
    'mark_example',
    { verdict: 'good', scope: 'range', composition: 'child', from: 0, to: 1, note: 'a clip', still: false, clip: false },
    ctx,
  )) as { id: string };
  await registry.run('promote_example', { id: example.id, name: TEMPLATE }, ctx);
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-monkey-bundles-'));
  await registry.run('export_item', { kind: 'composition', name: 'other', to: out }, ctx);
  await registry.run('export_item', { kind: 'asset', name: 'badge', to: out }, ctx);
  const bundles = { composition: path.join(out, 'other.moga'), asset: path.join(out, 'badge.moga') };
  // The chip packed (import_package brings it in), and another project with tokens and a card of its own to copy
  // from and write back to (import_tokens, import_item, update_original).
  const packed = (await registry.run('pack_component', { tag: 'mk-chip', version: '1.0.0', preview: false }, ctx)) as { file: string };
  const pkg = path.join(out, 'mk-chip.mogapkg');
  fs.renameSync(packed.file, pkg);
  const upDir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-monkey-upstream-'));
  fs.writeFileSync(path.join(upDir, 'moga.json'), JSON.stringify({ name: 'upstream' }));
  const up = createContext(upDir);
  await registry.run('put_token', { ref: '{brand.a}', value: '#00838f', type: 'color' }, up);
  await registry.run('put_token', { ref: '{up.ink}', value: '#4e342e', type: 'color' }, up);
  await registry.run('put_composition', { name: 'logo-card', composition: UPSTREAM_CARD }, up);
  const { dir: linkedDir, ...outer } = linkedVideos();
  const page = await sitePage();
  const elsewhere = {
    upstream: ((await registry.run('open_project', { dir: upDir }, ctx)) as { id: string }).id,
    package: pkg,
    hub: await monkeyHub(),
    ...outer,
    site: page.url,
  };
  // Undo never takes the fixture back: undoing its first change would delete the film, which no step may.
  const setup = new Set(((await registry.run('history', { limit: 20 }, ctx)) as { id: string }[]).map((c) => c.id));
  const read = (name: string) => fs.readFileSync(path.join(dir, 'compositions', name + '.json'), 'utf8');
  /** The project's compositions now, by name. */
  const names = () =>
    fs
      .readdirSync(path.join(dir, 'compositions'))
      .filter((f) => f.endsWith('.json'))
      .map((f) => f.slice(0, -5))
      .sort();
  /** The files under media/, as paths in the project (media/…), sorted. */
  const mediaFiles = () =>
    (fs.readdirSync(path.join(dir, 'media'), { recursive: true }) as string[])
      .map((f) => 'media/' + f.split(path.sep).join('/'))
      .filter((f) => fs.statSync(path.join(dir, f)).isFile())
      .sort();
  /** The project's own tokens file (moga.json "tokens"), as text, and the refs it sets. */
  const tokenFile = () => {
    const f = (JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8')) as { tokens?: string }).tokens;
    return f && fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), 'utf8') : '';
  };
  const ownTokens = () => {
    const refs: string[] = [];
    const walk = (x: unknown, at: string[]) => {
      if (!x || typeof x !== 'object') return;
      if ('$value' in x) refs.push(`{${at.join('.')}}`);
      else for (const [k, v] of Object.entries(x)) if (!k.startsWith('$')) walk(v, [...at, k]);
    };
    const text = tokenFile();
    if (text) walk(JSON.parse(text), []);
    return refs.sort();
  };
  /** The project's assets by name, with each one's kind. */
  const assets = () =>
    Object.fromEntries(
      fs
        .readdirSync(path.join(dir, 'assets'))
        .filter((f) => f.endsWith('.json'))
        .map((f) => [f.slice(0, -5), (JSON.parse(fs.readFileSync(path.join(dir, 'assets', f), 'utf8')) as { type: string }).type]),
    );
  /** The last few changes since the project was made, with the elements each changed. */
  const past = async (): Promise<Past[]> => {
    const commits = ((await registry.run('history', { limit: 6 }, ctx)) as { id: string }[]).filter((c) => !setup.has(c.id)).slice(0, 4);
    return Promise.all(
      commits.map(async (c) => ({ id: c.id, units: ((await registry.run('changes', { commit: c.id }, ctx)) as { units: Past['units'] }).units })),
    );
  };
  /** The files history keeps (compositions, assets, moga.json and the project's tokens), as one string. */
  const tracked = () =>
    [
      ...names().map((n) => n + '\n' + read(n)),
      ...Object.keys(assets()).map((n) => n + '\n' + fs.readFileSync(path.join(dir, 'assets', n + '.json'), 'utf8')),
      fs.readFileSync(path.join(dir, 'moga.json'), 'utf8'),
      tokenFile(),
    ].join('\0');
  /** What the library holds besides documents, and the texts the compositions show (row 13). */
  const library = (docs: Record<string, Doc>): State['library'] => {
    const json = (f: string) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    const list = (d: string) => (fs.existsSync(path.join(dir, d)) ? fs.readdirSync(path.join(dir, d)) : []);
    const kept = list('library/examples').map((f) => json(`library/examples/${f}`) as { id: string; status?: string; composition?: string; on?: string });
    const texts = new Set<string>();
    const walk = (x: unknown) => {
      if (Array.isArray(x)) x.forEach(walk);
      else if (x && typeof x === 'object')
        for (const [k, v] of Object.entries(x)) {
          if (k === 'text' && typeof v === 'string' && v.trim()) texts.add(v);
          else walk(v);
        }
    };
    walk(Object.values(docs));
    return {
      notes: kept
        .filter((x) => x.status !== undefined)
        .map((x) => ({ id: x.id, ...(x.composition ? { composition: x.composition } : {}), ...(x.on ? { on: x.on } : {}) })),
      examples: kept.filter((x) => x.status === undefined).map((x) => x.id),
      chats: list('chats')
        .filter((f) => f.endsWith('.json'))
        .map((f) => f.slice(0, -5)),
      folders: fs.existsSync(path.join(dir, 'library/folders.json')) ? (json('library/folders.json').folders as string[]) : [],
      codebases: ((json('moga.json').codebases ?? []) as { name: string }[]).map((c) => c.name),
      documents: list('documents').filter((d) => fs.existsSync(path.join(dir, 'documents', d, 'document.json'))),
      sites: list('sites').filter((d) => fs.existsSync(path.join(dir, 'sites', d, 'site.json'))),
      texts: [...texts].sort(),
      components: list('components').filter((t) => fs.existsSync(path.join(dir, 'components', t, 'component.js'))),
      strings: fs.existsSync(path.join(dir, 'locales/fr.json')) ? Object.keys(json('locales/fr.json')).sort() : [],
    };
  };
  const table = () => {
    const f = path.join(dir, 'library', 'media.json');
    return fs.existsSync(f) ? (JSON.parse(fs.readFileSync(f, 'utf8')) as State['table']) : {};
  };
  return {
    dir,
    ctx,
    read,
    names,
    mediaFiles,
    /** Every file the keys read, as one string: equal files, equal project. The compositions by name, moga.json and the
     * project's tokens, the media table, and each media file by its path, size and age, as a key reads it
     * (ops/frame-keys.ts stamp). */
    files: () =>
      [
        ...names().map((n) => n + '\n' + read(n)),
        fs.readFileSync(path.join(dir, 'moga.json'), 'utf8'),
        tokenFile(),
        JSON.stringify(table()),
        // the taste (its colours and motion presets) and the French the film is also drawn in
        ...['TASTE.md', 'locales/fr.json'].map((f) => (fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), 'utf8') : '')),
        // the project's components and kept sites, by what they hold and their stamps
        ...['components', 'sites', 'assets'].flatMap((d) =>
          (fs.readdirSync(path.join(dir, d), { recursive: true }) as string[])
            .sort()
            .filter((f) => fs.statSync(path.join(dir, d, f)).isFile())
            .map((f) => {
              const st = fs.statSync(path.join(dir, d, f));
              return `${d}/${f}=${st.size}-${Math.round(st.mtimeMs)}:${fs.readFileSync(path.join(dir, d, f)).toString('base64')}`;
            }),
        ),
        ...mediaFiles().map((f) => {
          const st = fs.statSync(path.join(dir, f));
          return `${f}=${st.size}-${Math.round(st.mtimeMs)}`;
        }),
        // the linked video, wherever it is now
        ...elsewhere.linked.map((f) => {
          const st = fs.statSync(f, { throwIfNoEntry: false });
          return `${f}=${st ? `${st.size}-${Math.round(st.mtimeMs)}` : 'none'}`;
        }),
      ].join('\0'),
    tracked,
    /** The linked video's two places outside the project (none without ffmpeg). */
    linked: elsewhere.linked,
    /** Picks and runs one random enabled operation; a refused one throws, labelled. */
    async step(r: Rand, i: number): Promise<{ operation: Operation; element?: Layer; step: Step; label: string }> {
      // Read after the last step's keys were checked: listing what is missing finds a file moved by hand again, which
      // can rewrite a composition and so empty what there is to redo. So the history is read after it.
      const missing = ((await registry.run('missing_media', {}, ctx)) as { src: string }[]).map((m) => m.src);
      const history = (await registry.run('undo_state', {}, ctx)) as { undo: { id: string } | null; redo: unknown };
      const docs = Object.fromEntries(names().map((n) => [n, JSON.parse(read(n)) as Doc]));
      const s: State = {
        docs,
        library: library(docs),
        table: table(),
        // the files media steps act on (not the scripts a page loads, which import_file does not take)
        files: mediaFiles().filter((f) => !f.endsWith('.js')),
        tokens: ownTokens(),
        assets: assets(),
        bundles,
        elsewhere,
        references: (JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8')).references ?? []) as string[],
        held: ['assets', 'library/templates']
          .flatMap((d) => (fs.existsSync(path.join(dir, d)) ? fs.readdirSync(path.join(dir, d)).map((f) => fs.readFileSync(path.join(dir, d, f), 'utf8')) : []))
          .join('\n'),
        missing,
        variants,
        undoable: history.undo && !setup.has(history.undo.id) ? 1 : 0,
        past: await past(),
        redoable: history.redo ? 1 : 0,
        step: i,
      };
      const next = nextStep(s, r);
      const { operation, element, step } = next;
      const label = `step ${i} ${operation.category}.${operation.name}${element ? ' on ' + element.id : ''}: ${JSON.stringify(step.input, (k, v) => (k === 'data' ? `<${String(v).length} base64>` : v))}`;
      const was = operation.refused && tracked();
      try {
        if (step.op === OUTSIDE) outside(dir, step.input as Outside);
        else if (step.op === UPSTREAM) await registry.run((step.input as Step).op, (step.input as Step).input, up);
        else await registry.run(step.op, step.input, ctx);
      } catch (e) {
        // a refusal it must meet, and one that changed nothing, is a step too
        if (operation.refused?.test((e as Error).message) && tracked() === was) return { ...next, label: `${label} (refused, as it must be)` };
        throw new Error(`${label} was refused: ${(e as Error).message}`, { cause: e });
      }
      return { ...next, label };
    },
    remove: () => {
      fs.rmSync(dir, { recursive: true, force: true });
      fs.rmSync(out, { recursive: true, force: true });
      fs.rmSync(upDir, { recursive: true, force: true });
      fs.rmSync(linkedDir, { recursive: true, force: true });
      page.close();
      void ctx.renderer.close();
    },
  };
}

/** A change made to the project's files outside MOGA, as a person does in Finder or a sync tool does. */
function outside(dir: string, o: Outside) {
  if ('write' in o) {
    // a file written again under its name, padded to another size, so its stamp changes within a millisecond too
    const f = path.resolve(dir, o.write);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const data = Buffer.from(o.data, 'base64');
    const was = fs.statSync(f, { throwIfNoEntry: false })?.size;
    fs.writeFileSync(f, Buffer.concat([data, Buffer.from(data.length === was ? ' ' : '')]));
    return;
  }
  const from = path.resolve(dir, o.from);
  if (o.to === null) fs.rmSync(from);
  else {
    fs.mkdirSync(path.dirname(path.resolve(dir, o.to)), { recursive: true });
    fs.renameSync(from, path.resolve(dir, o.to));
  }
}
