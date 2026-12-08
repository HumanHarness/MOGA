// What a piece of feedback is on when it is not a composition: any other library item the Studio previews, named as
// kind:name the way a mention names it (asset:card, reference:media/clip.mp4, media:media/logo.png, skill:storyboard,
// rule:no-tiny-text, code:site/app.tsx, component:stat-tile). A video or a sound has time, so a comment on it keeps t..to
// in its own seconds; a picture or a video keeps a circled region in its own pixels; anything else is commented on whole.
import fs from 'node:fs';
import path from 'node:path';
import type { Project } from './project.ts';

/** The kinds of library item a comment can be on besides a composition. */
export const ON_KINDS = ['asset', 'reference', 'media', 'rule', 'skill', 'code', 'component'] as const;
export type OnKind = (typeof ON_KINDS)[number];

/** kind:name split, or an error saying what is accepted. */
export function parseOn(on: string): { kind: OnKind; name: string } {
  const at = on.indexOf(':');
  const kind = on.slice(0, at) as OnKind;
  const name = on.slice(at + 1);
  if (at < 1 || !name || !ON_KINDS.includes(kind)) throw new Error(`on is kind:name, kind one of ${ON_KINDS.join(', ')} (got "${on}")`);
  return { kind, name };
}

/** A file inside the project, never outside it. */
const fileIn = (p: Project, rel: string) => {
  const f = path.resolve(p.dir, rel);
  return f.startsWith(path.resolve(p.dir) + path.sep) && fs.existsSync(f);
};

/** Whether the item a comment is on is still in the project, as far as the project's files say. A rule, a skill or a
 * code file is not checked here: they live in places the project alone does not list (the skills, linked codebases). */
export function onExists(p: Project, on: string): boolean {
  let o: { kind: OnKind; name: string };
  try {
    o = parseOn(on);
  } catch {
    return false;
  }
  if (o.kind === 'asset') return p.list('assets').includes(o.name);
  if (o.kind === 'reference' || o.kind === 'media') return fileIn(p, o.name);
  if (o.kind === 'component') return fileIn(p, path.join('components', o.name));
  return true;
}

/** The item a new comment is on, checked: it must be there. */
export function checkOn(p: Project, on: string): string {
  const o = parseOn(on);
  const name = o.kind === 'reference' || o.kind === 'media' ? o.name.replace(/\\/g, '/') : o.name;
  const named = `${o.kind}:${name}`;
  if (!onExists(p, named)) throw new Error(`${named} is not in the project`);
  return named;
}

/** Each feedback operation is about a composition or, with on, another library item: exactly one of them. */
export function oneSubject(i: { composition?: string; on?: string }, need = true) {
  if (i.composition && i.on) throw new Error('give composition or on, not both');
  if (need && !i.composition && !i.on) throw new Error('give the composition, or on: the library item (kind:name) it is on');
}
