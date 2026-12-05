// A composition as a bundle item (kind "composition"): what export_item writes for it, laid out under
// compositions/<name>/ in the bundle (its document, the assets it uses, the translations of its strings, the project
// tokens and motion presets it names), while what it needs that a bundle carries as items of their own goes beside it
// as those items: the project components it draws, the media files and colour looks it points at, and the
// compositions nested in it. Importing one copies it into the project as import_item copies one from another project
// (ops/exchange.ts copyInto), after its components and media are in place, under its own name.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Doc } from '../core/types.ts';
import { componentsUsed, copyInto, exportBundle, mediaIn, wholeDoc } from './exchange.ts';
import { folderFiles } from './packages.ts';
import { COMPOSITION_NAME, itemOfPath, type BundleKind } from './package-format.ts';
import { Project as ProjectClass, type Project } from './project.ts';

type Files = Record<string, Uint8Array>;
export const compositionBase = (name: string) => `compositions/${name}/`;

/** What a composition needs that goes in a bundle as items of its own: the components it draws, the media files and
 * colour looks it points at (by their place under media/, as a bundle names them), the compositions nested in it, and
 * the media whose names a package cannot hold. */
export function compositionNeeds(p: Project, name: string): { items: { kind: BundleKind; name: string }[]; unnamed: string[]; missing: string[] } {
  const whole = wholeDoc(p, name);
  const items: { kind: BundleKind; name: string }[] = componentsUsed(p, whole).map((tag) => ({ kind: 'component', name: tag }));
  const unnamed: string[] = [];
  const missing: string[] = [];
  for (const m of [...mediaIn(whole)].sort()) {
    if (!fs.existsSync(path.join(p.dir, m))) missing.push(m);
    else {
      const it = itemOfPath(m);
      if (it && (it.kind === 'media' || it.kind === 'lut')) items.push(it);
      else unnamed.push(m);
    }
  }
  for (const c of nestedIn(whole)) if (c !== name && p.list('compositions').includes(c)) items.push({ kind: 'composition', name: c });
  return { items, unnamed, missing };
}

/** What a composition item needs from the bundle it is in, as "<kind>:<name>" keys: the components its document and
 * assets draw, the media and colour looks they point at, and the compositions nested in it. */
export function needsInBundle(files: Files, name: string): string[] {
  const base = compositionBase(name);
  const docs = Object.entries(files)
    .filter(([rel]) => rel.startsWith(base) && /^(compositions|assets)\/[^/]+\.json$/.test(rel.slice(base.length)))
    .map(([, b]) => {
      try {
        return JSON.parse(new TextDecoder().decode(b)) as unknown;
      } catch {
        return null;
      }
    });
  const out = new Set<string>();
  const walk = (x: unknown) => {
    if (Array.isArray(x)) x.forEach(walk);
    else if (x && typeof x === 'object') {
      const o = x as { type?: unknown; props?: { tag?: unknown; composition?: unknown } };
      if (o.type === 'component' && typeof o.props?.tag === 'string') out.add(`component:${o.props.tag}`);
      if (o.type === 'composition' && typeof o.props?.composition === 'string' && o.props.composition !== name) out.add(`composition:${o.props.composition}`);
      Object.values(x).forEach(walk);
    }
  };
  docs.forEach(walk);
  for (const m of mediaIn(docs)) {
    const it = itemOfPath(m);
    if (it) out.add(`${it.kind}:${it.name}`);
  }
  return [...out].sort();
}

/** The other compositions a document places as elements (props.composition). */
function nestedIn(v: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(v)) v.forEach((x) => nestedIn(x, out));
  else if (v && typeof v === 'object') {
    const o = v as { type?: unknown; props?: { composition?: unknown } };
    if (o.type === 'composition' && typeof o.props?.composition === 'string') out.add(o.props.composition);
    Object.values(v).forEach((x) => nestedIn(x, out));
  }
  return out;
}

/** A composition's files as a bundle holds them (empty: it is not here): export_item's folder without the media and
 * components (items of their own), and without where this copy came from, so the same composition always packs to the
 * same bytes, here and in a project that imported it. */
export function compositionFiles(dir: string, name: string): Files {
  if (!COMPOSITION_NAME.test(name) || !fs.existsSync(path.join(dir, 'compositions', `${name}.json`))) return {};
  const p = new ProjectClass(dir);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-composition-'));
  try {
    const { bundle } = exportBundle(p, 'compositions', name, tmp, false);
    const out: Files = {};
    const json = (v: unknown) => new TextEncoder().encode(JSON.stringify(v, null, 2) + '\n');
    for (const [rel, b] of Object.entries(folderFiles(bundle))) {
      let bytes = b;
      if (rel === 'moga-bundle.json') bytes = json({ kind: 'compositions', name });
      else if (rel === 'moga.json') {
        const { packages: _p, ...rest } = JSON.parse(new TextDecoder().decode(b)) as Record<string, unknown>;
        bytes = json(rest);
      } else if (rel.startsWith('compositions/') || rel.startsWith('assets/')) {
        const doc = JSON.parse(new TextDecoder().decode(b)) as { from?: unknown; meta?: { from?: unknown } };
        delete doc.from;
        if (doc.meta) delete doc.meta.from;
        bytes = json(doc);
      }
      out[compositionBase(name) + rel] = bytes;
    }
    return out;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** Copies a composition item into the project under its own name (one there already is replaced: the import decided
 * it may be), its components and media already written as the bundle's other items. */
export function writeComposition(p: Project, name: string, files: Files, from: { package: string; version: string }): void {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-composition-'));
  try {
    const base = compositionBase(name);
    for (const [rel, b] of Object.entries(files)) {
      if (!rel.startsWith(base)) continue;
      const f = path.join(tmp, ...rel.slice(base.length).split('/'));
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, b);
    }
    // the media it points at are this project's now (written as the bundle's media items): the copy finds them there
    const src = new ProjectClass(tmp);
    for (const m of mediaIn(JSON.parse(fs.readFileSync(path.join(tmp, 'compositions', `${name}.json`), 'utf8')) as Doc)) {
      const at = path.join(p.dir, m);
      if (fs.existsSync(at)) {
        fs.mkdirSync(path.dirname(path.join(tmp, m)), { recursive: true });
        fs.copyFileSync(at, path.join(tmp, m));
      }
    }
    if (p.list('compositions').includes(name)) p.remove('compositions', name);
    copyInto(src, p, 'compositions', name, { from: { project: `package:${from.package}`, projectName: from.package, name, version: from.version } });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
