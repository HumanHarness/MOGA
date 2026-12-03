// Material a person brings for a film: websites taken for their look (add_site), and documents to read (a PDF, a Word
// file, notes: import_file takes them in, ops/documents.ts), read a stretch at a time and let go. Part of the operation
// registry (DP6): ops/registry.ts lists these in OPERATIONS at their place.
import fs from 'node:fs';
import path from 'node:path';
import type { Operation } from '../operation.ts';
import { forget } from '../organize.ts';
import { checkSiteUrl, listSites, removeSite, saveSite, siteName, sitesDir, type SiteCapture } from '../sites.ts';
import { READ_MAX, readDocument, removeDocument } from '../documents.ts';

export const MATERIAL_OPERATIONS: Operation[] = [
  {
    name: 'add_site',
    openWorld: true,
    fr: 'FR1',
    description:
      "Take a website as a reference for a promo's look, lighter than a codebase: open url, keep its first screen in light and dark and the whole page (sites/<name>/light.png, dark.png, full.png), and the design values it really uses: colours by how much of the screen they cover, the CSS custom properties on :root, fonts, corner radii, and the words of its headings and buttons. Adding the same name again captures it afresh. Then @ reaches it, and the agent builds in that style.",
    mutates: true,
    input: {
      type: 'object',
      required: ['url'],
      properties: {
        url: { type: 'string', description: 'http or https address' },
        name: { type: 'string', description: 'What @ calls it (default: its host)' },
      },
    },
    positional: ['url'],
    // the page is opened and kept into a folder of its own beside the sites, then moved into place under the lock
    prepare: async (ctx, i) => {
      const url = checkSiteUrl(i.url);
      const kept = listSites(ctx.project.dir);
      const name =
        i.name ??
        kept.find((x) => x.url === url)?.name ??
        siteName(
          url,
          kept.map((x) => x.name),
        );
      // under its own name (the parts it keeps point at /sites/<name>/…), in a folder listSites does not read
      const box = path.join(sitesDir(ctx.project.dir), `.capturing-${process.pid}-${Date.now()}`);
      try {
        return { name, box, capture: await ctx.renderer.site(url, path.join(box, name)) };
      } catch (e) {
        fs.rmSync(box, { recursive: true, force: true });
        throw e;
      }
    },
    run: (ctx, _i, { name, box, capture }: { name: string; box: string; capture: SiteCapture }) => {
      const from = path.join(box, name);
      const dest = path.join(sitesDir(ctx.project.dir), name);
      fs.rmSync(dest, { recursive: true, force: true });
      fs.renameSync(from, dest);
      fs.rmSync(box, { recursive: true, force: true });
      // the pictures it names by path, where they are now
      const moved = JSON.parse(JSON.stringify(capture).split(JSON.stringify(from).slice(1, -1)).join(JSON.stringify(dest).slice(1, -1)));
      return saveSite(ctx.project.dir, name, moved);
    },
  },
  {
    name: 'list_sites',
    fr: 'FR1',
    description: 'Websites kept as references (add_site): name, address, title, when captured, the pictures and the design values read from them.',
    input: { type: 'object', properties: {} },
    run: (ctx) => listSites(ctx.project.dir),
  },
  {
    name: 'delete_site',
    destructive: true,
    fr: 'FR1',
    description: 'Stop using a website as a reference: its pictures and values under sites/<name>/ are removed.',
    mutates: true,
    input: { type: 'object', required: ['name'], properties: { name: { type: 'string', description: 'Site name (search kind site)' } } },
    positional: ['name'],
    run: (ctx, i) => {
      removeSite(ctx.project.dir, i.name);
      forget(ctx.project, { kind: 'site', name: i.name });
      return { deleted: i.name };
    },
  },
  {
    name: 'read_document',
    idempotent: true,
    fr: 'FR1',
    description: `Read a document the person brought (a PDF, Word file or notes: search kind document, or @ in their message) a stretch at a time: pages ("3", "3-5", "12-" to the end), the part under a heading of its outline, or q: the passages that hold every word, each with its page. Without any, from the start. Each page comes after a [p.N] line: cite what a film says from it as document:<name>#p<N> (in basis, and to the person as p.N). An answer stops at max characters (default ${READ_MAX}) and says where to read on. Read only what the work needs: the outline (lookup document:<name>) shows where things are.`,
    input: {
      type: 'object',
      required: ['name'],
      properties: {
        name: { type: 'string', description: 'The document (search kind document)' },
        pages: { type: 'string', description: 'A page or a stretch: "3", "3-5", "12-"' },
        heading: { type: 'string', description: 'Words of a heading in its outline: the part under it' },
        q: { type: 'string', description: 'Words every passage must hold' },
        max: { type: 'integer', minimum: 500, maximum: 40000, description: `Most characters (default ${READ_MAX})` },
      },
    },
    positional: ['name'],
    run: (ctx, i) => readDocument(ctx.project.dir, i.name, i),
  },
  {
    name: 'delete_document',
    destructive: true,
    fr: 'FR1',
    description: 'Let a document go: its file and the words taken out of it under documents/<name>/ are removed.',
    mutates: true,
    input: { type: 'object', required: ['name'], properties: { name: { type: 'string', description: 'The document (search kind document)' } } },
    positional: ['name'],
    run: (ctx, i) => {
      removeDocument(ctx.project.dir, i.name);
      forget(ctx.project, { kind: 'document', name: i.name });
      return { deleted: i.name };
    },
  },
];
