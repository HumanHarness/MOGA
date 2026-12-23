// What a change was based on (FR1.10): an agent reads rules, the taste, earlier feedback and earlier changes before it
// changes something, and names the ones it followed on the change (`basis` on the operation, kept on the commit), so a
// person sees why the change is the way it is. One address for each thing that can be read, `<kind>:<id>`:
//   rule:layout/collision   a lint rule, a taste rule (rule:taste/<id>) or the project's own (rule:project/<id>)
//   taste                   the project's TASTE.md (its style, overrides and prose)
//   feedback:<id>           a comment, finding or good / bad mark
//   commit:<id>             an earlier change in the history
//   composition:<name>  asset:<name>  template:<name>  reference:<path>  media:<path>  skill:<name>
//   token:<id>  component:<tag>  site:<name>  codebase:<name>
//   document:<name>         a PDF, Word file or notes the person brought; document:<name>#p12 its page 12
// Finding them is two steps, as a web search is followed by opening a page: search returns refs with a title and a
// line of summary; lookup returns one in full.
import { tsxDefinition } from './tsx-components.ts';
import { tsxNames, tsxSummary } from './tsx-list.ts';
import { compileTsx } from './tsx-compile.ts';
import type { PlacedSound } from '../core/sound-track.ts';
import { filePath } from './media-ids.ts';
import fs from 'node:fs';
import path from 'node:path';
import type { Project } from './project.ts';
import type { Chats } from '../agent/chat.ts';
/** What finding a ref needs: the project, and its conversations for a skill (an operation's context is one). */
export type RefScope = { project: Project; chats: Chats };
import * as history from './history.ts';
import { Library, type Example } from './library.ts';
import { statusOf } from './feedback.ts';
import { describeRules, readTaste } from './taste.ts';
import { listMedia, listReferences } from './references.ts';
import { RULES } from '../core/lint.ts';
import { elementIds } from '../core/core.ts';
import { descriptionOf } from './descriptions.ts';
import * as tokens from './tokens.ts';
import { listSites } from './sites.ts';
import { codebases, summarize } from './codebases.ts';
import { cardOf, getDocument, readDocument } from './documents.ts';

import { CAPTION_MOMENT, captionMoment, clock, moment, MOMENT, usesOf } from './search-said.ts';
import { REF_KINDS, type RefKind, type RefBrief } from '../core/change-review.ts';
import { coded } from '../core/error-code.ts';
export { REF_KINDS, type RefKind, type RefBrief } from '../core/change-review.ts';

/** A summary is one line: long text is cut at about this many characters. */
export const SUMMARY = 140;
export const brief = (s: string | undefined, n = SUMMARY) => {
  const one = (s ?? '').replace(/\s+/g, ' ').trim();
  return one.length > n ? `${one.slice(0, n - 1).trimEnd()}…` : one;
};

export function parseRef(ref: string): { kind: RefKind; id: string } {
  const k = ref.indexOf(':');
  const kind = (k < 0 ? ref : ref.slice(0, k)) as RefKind;
  const id = k < 0 ? '' : ref.slice(k + 1);
  if (!REF_KINDS.includes(kind)) throw new Error(`"${ref}" is not a ref: <kind>:<id>, kind one of ${REF_KINDS.join(', ')}`);
  if (!id && kind !== 'taste') throw new Error(`"${ref}" names no ${kind}`);
  return { kind, id };
}

const exampleBrief = (e: Example): RefBrief => ({
  ref: `feedback:${e.id}`,
  kind: 'feedback',
  id: e.id,
  title: brief(e.note, 80),
  summary: [e.verdict, statusOf(e), e.author, e.address].filter(Boolean).join(' · '),
});
const commitBrief = (c: history.Commit): RefBrief => ({
  ref: `commit:${c.id}`,
  kind: 'commit',
  id: c.id,
  title: brief(c.message, 80),
  summary: [c.at.slice(0, 16).replace('T', ' '), c.author.kind, c.op, [...new Set(c.changes.map((x) => x.path))].slice(0, 3).join(', ')]
    .filter(Boolean)
    .join(' · '),
});

/** Every lint rule and taste rule, in brief. */
export function rules(ctx: RefScope): RefBrief[] {
  const taste = readTaste(ctx.project.dir);
  return [
    ...Object.entries(RULES).map(([id, r]) => ({
      ref: `rule:${id}`,
      kind: 'rule' as const,
      id,
      title: id,
      summary: `${r.sev} · ${brief(r.doc)}`,
      tags: [r.sev],
    })),
    ...taste.rules.map((r) => {
      const bound = [
        r.min !== undefined ? `≥ ${r.min}` : '',
        r.max !== undefined ? `≤ ${r.max}` : '',
        r.not ? `not ${r.not.join('/')}` : '',
        r.only ? `only ${r.only.join('/')}` : '',
      ]
        .filter(Boolean)
        .join(' ');
      return {
        ref: `rule:taste/${r.id}`,
        kind: 'rule' as const,
        id: `taste/${r.id}`,
        title: `taste/${r.id}`,
        summary: brief(`${r.severity} · ${r.feature} ${bound}${r.because ? ` · ${r.because}` : ''}`),
        tags: ['taste', r.severity],
      };
    }),
    // the project's own rules written as code (lint/<id>.ts), reported as project/<id>
    ...describeRules(ctx.project).map((r) => ({
      ref: `rule:project/${r.id}`,
      kind: 'rule' as const,
      id: `project/${r.id}`,
      title: `project/${r.id}`,
      summary: brief(r.description),
      tags: ['project', 'code'],
    })),
  ];
}

/** The history, newest first, in brief. */
export const commits = (ctx: RefScope): RefBrief[] => history.commits(ctx.project).reverse().map(commitBrief);

/** One ref in brief; throws when it names nothing. */
export function describe(ctx: RefScope, ref: string): RefBrief {
  const { kind, id } = parseRef(ref);
  const p = ctx.project;
  const one = (b: Omit<RefBrief, 'ref' | 'kind' | 'id'>): RefBrief => ({ ref: id ? `${kind}:${id}` : kind, kind, id, ...b });
  switch (kind) {
    case 'rule': {
      const r = rules(ctx).find((x) => x.id === id);
      if (!r) throw new Error(`no rule "${id}"`);
      return r;
    }
    case 'taste': {
      const t = readTaste(p.dir);
      return one({ title: 'TASTE.md', summary: brief(`extends ${t.style.name} · ${t.prose.project || t.prose.style}`) });
    }
    case 'feedback':
      return exampleBrief(new Library(p).example(id));
    case 'commit':
      return commitBrief(history.get(p, id));
    case 'composition': {
      // a caption it shows, by its track and the seconds on its clock (search-said.ts): composition:<name>/<track>@<from>-<to>
      if (CAPTION_MOMENT.test(id)) {
        const m = captionMoment(p.dir, id);
        if (!m) throw coded('composition/missing', { name: id }, `no caption of "${id}" then`);
        return one({ title: m.line.text, summary: `${m.said.media.replace('/', ' · ')} · ${clock(m.line.start)}–${clock(m.line.end)}` });
      }
      if (tsxNames(p).includes(id)) {
        const s = tsxSummary(p, id);
        return one({
          title: s.title,
          summary: `${s.width}×${s.height} · ${s.fps} fps · ${s.duration} s · ${s.elements} ${s.elements === 1 ? 'element' : 'elements'}`,
        });
      }
      const d = p.get('compositions', id);
      return one({ title: d.meta?.title ?? id, summary: `${d.meta?.width}×${d.meta?.height} · ${elementIds(d).length} elements` });
    }
    case 'asset': {
      const a = p.assets()[id];
      if (!a) throw coded('asset/missing', { name: id }, `no asset "${id}"`);
      return one({ title: id, summary: brief(`${a.type} · ${a.description ?? ''}`) });
    }
    case 'template': {
      const t = new Library(p).template(id);
      return one({ title: id, summary: brief(`${t.kind} · ${t.description}`) });
    }
    case 'reference': {
      const r = listReferences(p.dir, p.config.references).find((x) => x.path === filePath(p.dir, id));
      if (!r) throw new Error(`no reference "${id}"`);
      return one({ title: r.name, summary: `${r.duration} s · ${r.width}×${r.height}` });
    }
    case 'media': {
      // a moment of a file, by what is said then (search-said.ts): media:<id>@<from>-<to>
      if (MOMENT.test(id)) {
        const m = moment(p.dir, id);
        if (!m) throw coded('media/missing', { name: id }, `nothing is said in "${id}" (its transcript names no line then)`);
        return one({ title: m.line.text, summary: `${path.basename(m.said.path)} · ${clock(m.line.start)}–${clock(m.line.end)}` });
      }
      // a file by its id (media:<id>, as an element names it) or its path
      const at = filePath(p.dir, id);
      const m = listMedia(p.dir).find((x) => x.path === at);
      // a video under media/ is listed as a reference
      if (!m && listReferences(p.dir, p.config.references).some((x) => x.path === at)) return describe(ctx, `reference:${at}`);
      if (!m) throw coded('media/missing', { name: id }, `no media "${id}"`);
      return one({ title: m.name, summary: m.kind });
    }
    case 'skill': {
      const s = ctx.chats.skills().find((x) => x.name === id);
      if (!s) throw new Error(`no skill "${id}"`);
      return one({ title: `/${s.name}`, summary: brief(s.description) });
    }
    case 'token': {
      const n = ownToken(p, id);
      const name = (n.$extensions as { name?: unknown } | undefined)?.name;
      return one({
        title: typeof name === 'string' && name ? name : id,
        summary: brief(`${String(n.$type ?? '')} · ${typeof n.$value === 'string' ? n.$value : JSON.stringify(n.$value)}`),
      });
    }
    case 'component': {
      const def = tsxDefinition(p.dir, id);
      if (def) return one({ title: def.tag, summary: brief(def.description) });
      const c = p.components()[id];
      if (!c) throw new Error(`no component "${id}"`);
      return one({ title: c.title || id, summary: brief(c.description) });
    }
    case 'site': {
      const w = listSites(p.dir).find((x) => x.name === id);
      if (!w) throw new Error(`no site "${id}"`);
      return one({ title: w.title || id, summary: w.url });
    }
    case 'codebase': {
      const c = codebases(p.config).find((x) => x.name === id);
      if (!c) throw new Error(`no codebase "${id}"`);
      return one({ title: id, summary: c.path });
    }
    case 'document': {
      // a page of it is cited as document:<name>#p<N>
      const [name, page] = id.split('#p');
      const d = getDocument(p.dir, name);
      if (page !== undefined && (!d.pages || !(+page >= 1 && +page <= d.pages))) throw new Error(`${name} has no page ${page}`);
      return one({
        title: page ? `${d.title} p.${page}` : d.title,
        summary: [d.format.toUpperCase(), d.pages ? `${d.pages} pages` : '', `${d.chars} characters`].filter(Boolean).join(' · '),
      });
    }
  }
}

/** A token of the project's own file, by its id (brand.primary or {brand.primary}). */
function ownToken(p: Project, id: string) {
  const n = tokens.at(tokens.readOwn(p), tokens.pathOf(id));
  if (!n) throw new Error(`no token "${id}"`);
  return n;
}

/** The refs that name nothing (an id made up would link the change to nothing). */
export function missing(ctx: RefScope, refs: string[]): string[] {
  return refs.filter((r) => {
    try {
      describe(ctx, r);
      return false;
    } catch {
      return true;
    }
  });
}

/** The same refs, in brief; a ref whose thing is gone since (a deleted asset) stays, saying so. */
export const describeAll = (ctx: RefScope, refs: string[]): (RefBrief & { gone?: true })[] =>
  refs.map((r) => {
    try {
      return describe(ctx, r);
    } catch {
      const k = r.indexOf(':');
      return { ref: r, kind: (k < 0 ? r : r.slice(0, k)) as RefKind, id: k < 0 ? '' : r.slice(k + 1), title: r, gone: true as const };
    }
  });

/** One ref in full, as lookup answers it. A line of a transcript also says where it is heard: heard, each composition
 * and clip whose sound plays it and its seconds there; not_heard when every composition was read and none plays it;
 * unchecked, the compositions that could not be read to say. A subtitle file's line says none of these: a subtitle file
 * is not a sound, and nothing says which clip its lines go with. */
export async function lookup(ctx: RefScope, ref: string, max?: number): Promise<RefBrief & { detail: unknown }> {
  const r = open(ctx, ref, max);
  const at = r.kind === 'media' && r.id ? moment(ctx.project.dir, r.id) : null;
  if (!at || at.said.from !== 'transcript') return r;
  const sounds = async (name: string) => {
    const s = await compileTsx(ctx.project.dir, `compositions/${name}.tsx`);
    if (!s.composition) throw new Error(`does not compile: ${s.diagnostics.map((d) => d.message).join('; ')}`);
    return (s.composition as { sounds?: PlacedSound[] }).sounds ?? [];
  };
  const u = await usesOf(ctx.project.dir, at.said, at.line, tsxNames(ctx.project), sounds);
  const where = {
    ...(u.heard.length ? { heard: u.heard } : u.unchecked.length ? {} : { not_heard: true }),
    ...(u.unchecked.length ? { unchecked: u.unchecked } : {}),
  };
  return { ...r, detail: { ...(r.detail as object), ...where } };
}

/** One ref in full: what lookup returns. Text is capped at max characters, saying how much was left out. */
export function open(ctx: RefScope, ref: string, max = 4000): RefBrief & { detail: unknown } {
  const b = describe(ctx, ref);
  const p = ctx.project;
  const cap = (s: string, n = max) => (s.length > n ? `${s.slice(0, n)}\n… (${s.length - n} more characters)` : s);
  const detail = ((): unknown => {
    switch (b.kind) {
      case 'rule': {
        if (b.id.startsWith('project/')) {
          const r = describeRules(p).find((x) => `project/${x.id}` === b.id)!;
          return { description: r.description, source: cap(fs.readFileSync(r.file, 'utf8')) };
        }
        if (!b.id.startsWith('taste/')) {
          const r = RULES[b.id]!;
          return { severity: r.sev, doc: r.doc };
        }
        return readTaste(p.dir).rules.find((r) => `taste/${r.id}` === b.id);
      }
      case 'taste': {
        const t = readTaste(p.dir);
        return {
          style: { name: t.style.name, description: t.style.description },
          seed: t.seed,
          variant: t.variant,
          maxHold: t.maxHold,
          rules: t.rules.map((r) => `rule:taste/${r.id}`),
          prose: cap([t.prose.project, t.prose.style].filter(Boolean).join('\n\n')),
        };
      }
      case 'feedback': {
        const { snapshot: _s, ...e } = new Library(p).example(b.id);
        return { ...e, ...(e.thread ? { thread: e.thread.slice(-6) } : {}) };
      }
      case 'commit': {
        const c = history.get(p, b.id);
        const fields = c.parent ? history.diff(p, c.parent, c.id).files.flatMap((f) => (f.changes ?? []).map((x) => ({ file: f.path, ...x }))) : [];
        return {
          at: c.at,
          parent: c.parent,
          author: c.author,
          op: c.op,
          message: c.message,
          ...(c.feedback ? { feedback: c.feedback.map((f) => `feedback:${f}`) } : {}),
          ...(c.basis ? { basis: c.basis } : {}),
          files: [...new Set(c.changes.map((x) => x.path))],
          fields: fields.slice(0, 40).map((f) => ({ ...f, before: clipValue(f.before), after: clipValue(f.after) })),
          ...(fields.length > 40 ? { more: fields.length - 40 } : {}),
        };
      }
      case 'composition': {
        const at = CAPTION_MOMENT.test(b.id) ? captionMoment(p.dir, b.id) : null;
        if (at)
          return {
            composition: at.said.media.split('/')[0],
            track: at.said.media.slice(at.said.media.indexOf('/') + 1),
            path: at.said.path,
            start: at.line.start,
            end: at.line.end,
            said: at.line.text,
            before: at.before?.text,
            after: at.after?.text,
          };
        if (tsxNames(p).includes(b.id)) return { path: `compositions/${b.id}.tsx`, read: 'Use your file tools to read the TSX.' };
        return {
          elements: (p.get('compositions', b.id).elements ?? []).map((l) => ({
            id: l.id,
            ...(l.start !== undefined ? { start: l.start } : {}),
            ...(l.end !== undefined ? { end: l.end } : {}),
            ...(l.elements ? { elements: l.elements.map((x) => x.id) } : {}),
          })),
          read: `get_composition ${b.id}`,
        };
      }
      case 'asset':
        return p.assets()[b.id];
      case 'template': {
        const t = new Library(p).template(b.id);
        return { kind: t.kind, description: t.description, duration: t.duration, scenes: t.scenes.map((s) => s.id), assets: Object.keys(t.assets) };
      }
      case 'reference':
        return listReferences(p.dir, p.config.references).find((x) => x.path === filePath(p.dir, b.id));
      case 'media': {
        const at = moment(p.dir, b.id);
        if (at) {
          const { line, before, after } = at;
          return {
            media: `media:${at.said.media}`,
            file: path.join(p.dir, at.said.path),
            start: line.start,
            end: line.end,
            said: line.text,
            before: before?.text,
            after: after?.text,
          };
        }
        const m = listMedia(p.dir).find((x) => x.path === filePath(p.dir, b.id))!;
        return { ...m, file: path.join(p.dir, m.path) };
      }
      case 'skill': {
        const s = ctx.chats.skills().find((x) => x.name === b.id)!;
        // a skill is instructions to follow: read whole (a guide runs to a few thousand words)
        return { source: s.source, body: cap(s.body, Math.max(max, 16000)) };
      }
      case 'token': {
        const { $extensions: ext, ...n } = ownToken(p, b.id);
        const { name, dark } = (ext ?? {}) as { name?: unknown; dark?: unknown };
        return { ...n, ...(name !== undefined ? { name } : {}), ...(dark !== undefined ? { dark } : {}), uses: tokens.usesOf(p, `{${b.id}}`) };
      }
      case 'component': {
        const def = tsxDefinition(p.dir, b.id);
        if (def) return { from: def.from, tag: def.tag, params: def.params };
        const c = p.components()[b.id]!;
        return { title: c.title, description: c.description, properties: c.properties };
      }
      case 'site': {
        const { sections: _s, parts: _p, ...w } = listSites(p.dir).find((x) => x.name === b.id)!;
        return w;
      }
      case 'codebase':
        return summarize(codebases(p.config).find((x) => x.name === b.id)!);
      case 'document': {
        const [name, page] = b.id.split('#p');
        return page ? readDocument(p.dir, name, { pages: page }) : cardOf(p.dir, name);
      }
    }
  })();
  // what an agent wrote down after looking at it (describe)
  const said = ['media', 'reference', 'asset', 'composition', 'component'].includes(b.kind) ? descriptionOf(p, `${b.kind}:${b.id}`) : undefined;
  return { ...b, detail, ...(said ? { described: said } : {}) };
}

/** A value in a field diff, short enough to read: long JSON is cut. */
function clipValue(v: unknown): unknown {
  if (v === undefined) return undefined;
  const s = JSON.stringify(v);
  return s.length > 200 ? `${s.slice(0, 200)}…` : v;
}
