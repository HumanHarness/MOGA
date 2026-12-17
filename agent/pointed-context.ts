// What a pointed moment or note brings beside its elements (agent/chat.ts pointed): the motion presets they use, and
// the trail of the feedback on them.
import { threadBrief } from './note-asks.ts';
import type { Project } from '../ops/project.ts';
import type { Example } from '../ops/library.ts';
import { trail } from '../ops/trail.ts';
import { motionPresets } from '../ops/motion-presets.ts';

/** The motion presets the pointed elements use, each step measured (what list_motion says of them), so a change to
 * their timing needs no listing first. Only those: every preset of their role by settle time made the model weigh
 * them all and think longer than the read it saved (live A/B). '' when they use none. */
export function motionOf(project: Project, text: string): string {
  const all = motionPresets(project);
  const named = new Set([...text.matchAll(/"use":"([\w-]+)"/g)].map((m) => m[1]));
  const used = all.filter((m) => named.has(m.name));
  if (!used.length) return '';
  const round = (x: unknown) => (typeof x === 'number' ? +x.toFixed(3) : x);
  const lines = used.map(
    (m) =>
      `${m.name} (${m.role}): ${JSON.stringify(
        m.steps.map((s) => {
          const st = s as Record<string, unknown>;
          return Object.fromEntries(
            ['prop', 'from', 'to', 'by', 'ease', 'at', 'overshoot', 'settle'].filter((k) => st[k] !== undefined).map((k) => [k, round(st[k])]),
          );
        }),
      )}`,
  );
  return `<motion-used>\n    ${lines.join('\n    ')}\n  </motion-used>`;
}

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
