// What a pointed moment or note brings beside its elements (agent/chat.ts pointed): the motion presets they use, and
// the trail of the feedback on them.
import { inPageText, type InPage } from '../core/page-parts.ts';
import { keysTags, type Keys, type Target } from '../core/feedback-targets.ts';
import { threadBrief } from './note-asks.ts';
import type { Project } from '../ops/project.ts';
import type { Example } from '../ops/library.ts';
import { trail } from '../ops/trail.ts';

/** The trail of the feedback on some elements (and the note pointed at), what trail answers for them: each note
 * with a thread, a verdict or kept values, compactly. '' when none has any. */
export function trailOf(project: Project, composition: string, ids: string[], self?: string): string {
  const on = new Set(ids);
  const notes = trail(project, composition).notes.filter(
    (n) =>
      (n.id === self || (n.layer && on.has(n.layer)) || n.layers?.some((l) => on.has(l))) &&
      (n.thread.length || n.review || n.keep?.length || n.attempts?.length),
  );
  if (!notes.length) return '';
  const brief = notes.map((n) => ({
    id: n.id,
    text: n.text,
    status: n.status,
    ...(n.layer ? { layer: n.layer } : {}),
    ...(n.review ? { review: n.review } : {}),
    ...(n.thread.length
      ? {
          thread: n.thread.map(threadBrief),
        }
      : {}),
    ...(n.keep?.length ? { keep: n.keep } : {}),
  }));
  let json = JSON.stringify(brief);
  if (json.length > 3000) json = json.slice(0, 3000) + '…';
  return `<trail>${json}</trail>`;
}

/** Where a judged example sits: what, when and where on screen, so an agent can go straight to it. */
export const exampleAttrs = (e: Example) =>
  [
    `id="${e.id}" verdict="${e.verdict}" scope="${e.scope}"`,
    e.composition && `composition="${e.composition}"`,
    e.asset && `asset="${e.asset}"`,
    e.reference && `reference="${e.reference.replace(/"/g, "'")}"`,
    e.layer && `element="${e.layer}"`,
    e.t !== undefined && `t="${e.t}"`,
    e.from !== undefined && `from="${e.from}"`,
    e.to !== undefined && `to="${e.to}"`,
    e.local && `element_seconds="${e.local.from}-${e.local.to}"`,
    e.layers?.length && `elements="${e.layers.join(', ')}"`,
    e.region &&
      `region="x ${Math.round(e.region.x)}, y ${Math.round(e.region.y)}, w ${Math.round(e.region.w)}, h ${Math.round(e.region.h)} (${e.reference ? 'its own' : 'composition'} pixels)"`,
    e.mentions?.length && `mentions="${e.mentions.join(', ')}"`,
  ]
    .filter(Boolean)
    .join(' ');

/** What the pages pointed at draw there, after the tag that points at them. */
export const pagesSaid = (pages: InPage[] | undefined) => (pages?.length ? '\n' + inPageText(pages) : '');
/** What follows the tag of a moment or a note: what the pages pointed at draw there, then its keyframes. */
export const moreSaid = (q: { inPage?: InPage[]; keys?: Keys[]; targets?: Target[] }) => pagesSaid(q.inPage) + keysTags(q.keys ?? q.targets);
