// import_item, export_item and update_original: a composition or a taste taken to another project or a bundle on disk,
// and a copy written back over its original. Part of the operation registry (DP6); how a composition is copied is in
// ops/tsx-exchange.ts, bundles and tastes in ops/exchange.ts.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Origin } from '../../core/types.ts';
import type { Context } from '../context.ts';
import * as exchange from '../exchange.ts';
import { head } from '../history.ts';
import * as history from '../history.ts';
import { rpcOperation, type Operation } from '../operation.ts';
import { Project as ProjectDir, type Project } from '../project.ts';
import * as projects from '../projects.ts';
import { isTsxComposition, tsxCopyInto, tsxExportBundle, tsxFollow, tsxOrigin, tsxPushBack } from '../tsx-exchange.ts';
import { convertItem } from './convert-project.ts';

/** `use` with the project (or unpacked bundle) `src` holding composition `name` in TSX: `src` itself, or, for one still
 * in JSON, a copy of it in a temp folder with that composition converted. Nothing of `src` changes. */
async function inTsx<T>(ctx: Context, src: Project, name: string, use: (p: Project) => T): Promise<T> {
  if (isTsxComposition(src.dir, name) || !src.list('compositions').includes(name)) return use(src);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-item-'));
  try {
    for (const f of fs.readdirSync(src.dir))
      if (/^(compositions|assets|components|packages|pages|locales|styles|TASTE\.md|.*\.json)$/.test(f))
        fs.cpSync(path.join(src.dir, f), path.join(tmp, f), { recursive: true });
    const docs = [...src.list('compositions').map((n) => src.stageDoc(n)), src.assets()];
    for (const m of exchange.mediaIn(docs)) {
      const [from, to] = [path.join(src.dir, m), path.join(tmp, m)];
      if (!fs.statSync(from, { throwIfNoEntry: false })?.isFile() || fs.existsSync(to)) continue;
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(from, to, fs.constants.COPYFILE_FICLONE);
    }
    const project = new ProjectDir(tmp);
    await convertItem(ctx.convertReady)(project, name);
    return use(project);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** Refuses an asset, which only a project in JSON had: a composition carries what it draws. */
function notAsset(kind: string): void {
  if (kind === 'assets')
    throw new Error('this bundle holds one asset of an earlier MOGA, which kept elements in files of their own: import a composition that uses it');
}

export const exchangeOperations = (who: (ctx: Context, name: string, input: Record<string, unknown>) => Parameters<typeof history.around>[1]): Operation[] => [
  rpcOperation('import_item', {
    fr: 'FR1',
    description:
      "Copy a composition into this project from another project (project: its id, from search kind project, with kind and name) or from an exported bundle (bundle: a .moga folder, or a .moga.zip file, from export_item; kind and name default to what it holds): with the compositions it places, the components, packages and pages it uses, its media files, the translations of its words and the project tokens it names (added only where this project lacks them; ones already here win). The copy is this project's own: editing it never changes the original. It remembers where it came from (from in its meta: project, name, version). A composition it places that is already here and the same is shared; one that differs is copied as <name>-2 and the copy places that one. as names the copy (a free name is found otherwise). kind taste brings another project's taste (its TASTE.md: motion presets and limits, rules learned from feedback with their cases, tokens, its prose, its own style package, and the rule files in rules/*.md, added where missing): with no TASTE.md here it is taken whole, otherwise only what is missing is added and what this taste already says is kept. Read warnings: what may not read the same here.",
    mutates: true,
    positional: ['bundle'],
    run: async (ctx, i) => {
      if (!i.project === !i.bundle) throw new Error('give project (an id from search kind project) or bundle (a .moga folder), one of them');
      if (i.bundle) {
        // a zipped bundle (export_item zip) is unpacked into a temp folder first, removed once it is copied
        const zipped = fs.statSync(i.bundle, { throwIfNoEntry: false })?.isFile() ? exchange.unzipBundle(i.bundle) : null;
        const dir = zipped?.dir ?? i.bundle;
        try {
          const b = exchange.readBundle(dir);
          if ((i.kind ?? b.kind) === 'taste') return exchange.importTaste(dir, ctx.project, b.from.projectName ?? b.name);
          notAsset(b.kind);
          const name = i.name ?? b.name;
          const from = b.name === name ? b.from : undefined;
          return await inTsx(ctx, new ProjectDir(dir), name, (src) => tsxCopyInto(src, ctx.project, name, { as: i.as, from }));
        } finally {
          if (zipped) fs.rmSync(zipped.root, { recursive: true, force: true });
        }
      }
      const other = new ProjectDir(projects.projectById(i.project!).dir);
      if (i.kind === 'taste') return exchange.importTaste(other.dir, ctx.project, other.name);
      const name = i.name;
      if (!i.kind || !name) throw new Error('give kind and name: what to copy from that project');
      const from: Origin = { project: projects.idOf(other.dir), projectName: other.name, name, version: head(other)?.id };
      return inTsx(ctx, other, name, (src) => tsxCopyInto(src, ctx.project, name, { as: i.as, from }));
    },
  }),
  rpcOperation('update_original', {
    fr: 'FR1',
    description:
      'Write this copy (of a composition taken from another project with import_item) back over its original, in that project: the original project records it as a version of its own, which can be restored there. Use it only when the person asks to change the original too; by default a copy is changed on its own.',
    mutates: true,
    run: async (ctx, i) => {
      const from = tsxOrigin(ctx.project, i.name);
      if (!from) throw new Error(`"${i.name}" was not copied from another project: there is no original to change`);
      const origin = new ProjectDir(projects.projectById(from.project).dir);
      if (!isTsxComposition(origin.dir, from.name) && origin.list('compositions').includes(from.name))
        throw new Error(`"${origin.name}" is still in the format of an earlier MOGA: open it once, which converts it, then change the original`);
      const r = await history.around(origin, { ...who(ctx, 'update_original', i), message: i.message || `从「${ctx.project.name}」改了原件 ${i.name}` }, () =>
        tsxPushBack(ctx.project, origin, i.name),
      );
      // the copy now follows the version it wrote
      const v = head(origin)?.id;
      tsxFollow(ctx.project, i.name, v);
      return { ...r, version: v };
    },
  }),
  rpcOperation('export_item', {
    writes: true,
    idempotent: true,
    fr: 'FR1',
    description:
      "Write a composition to <to>/<name>.moga (to defaults to out/exports), a folder anyone can send to another person or computer and import with import_item { bundle }: with the compositions it places, the components, packages and pages it uses, the media files it names, the translations of its words (locales/) and the project tokens it names that MOGA does not define (tokens.json). Returns what went in; missing lists media it names that are not on disk. kind taste writes the project's taste instead (TASTE.md with its rules and their cases, the rule files in rules/*.md, and its own style package) to <to>/<name or taste>.moga; on the CLI `moga export-item taste <to>` works too.",
    positional: ['kind', 'name', 'to'],
    run: (ctx, i) => {
      // `export-item taste <to>`: a taste needs no name, so the second word is where it goes
      if (i.kind === 'taste') {
        if (i.to) return exchange.exportTaste(ctx.project, i.to, i.name);
        if (!i.name) throw new Error('give to: the folder to write the bundle in');
        return exchange.exportTaste(ctx.project, i.name);
      }
      const name = i.name;
      if (!name) throw new Error('give name: the composition to export');
      const bundle = (dir: string) => {
        const out = path.resolve(dir, `${name}.moga`);
        if (fs.existsSync(out)) throw new Error(`${out} exists already`);
        return tsxExportBundle(ctx.project, name, out);
      };
      // out/exports is MOGA's own: exporting again replaces the bundle there (a folder given is never overwritten)
      const to = i.to ?? path.join(ctx.outDir, 'exports');
      if (!i.zip) {
        if (!i.to) fs.rmSync(path.join(to, `${name}.moga`), { recursive: true, force: true });
        return bundle(to);
      }
      // the folder is made in a temp folder of its own and zipped: only the .zip lands in `to`
      const file = path.resolve(to, `${name}.moga.zip`);
      if (i.to && fs.existsSync(file)) throw new Error(`${file} exists already`);
      // the temp folder may not exist yet in the web version's in-memory file system
      fs.mkdirSync(os.tmpdir(), { recursive: true });
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-export-'));
      try {
        const r = bundle(tmp);
        const bytes = exchange.zipBundle(r.bundle);
        fs.mkdirSync(to, { recursive: true });
        fs.writeFileSync(file, bytes);
        return { ...r, bundle: file, bytes: bytes.length };
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
    },
  }),
];
