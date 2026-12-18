// What an agent needs to write a tour of the Studio on the spot (core/tour-rpc.ts): guide_targets lists the panels and the
// controls a step can point at, from the catalogue scripts/guide-targets.ts reads out of the Studio source, and
// checkTour holds a tour to it before show_in_studio hands it to the Studio.
import catalogue from './guide-targets.json' with { type: 'json' };
import { matches, type Tour, type TourStep } from '../../core/tour-rpc.ts';
import type { Operation } from '../operation.ts';

type Words = { en?: string; zh?: string };
type Target = { id: string; panel: string | null; panels?: string[]; kind: string; label?: Words; file: string };
type Panel = { id: string; title: Words; place?: string; file: string };
const PANELS = catalogue.panels as Panel[];
const TARGETS = catalogue.targets as Target[];

/** The catalogue's entry for a testID (a pattern's too). */
export const targetFor = (id: string) => TARGETS.find((t) => t.id === id) ?? TARGETS.find((t) => t.id.includes('*') && matches(t.id, id));

/** The tour with every step's panel filled in, or an error naming each step that points nowhere and what is close. */
export function checkTour(tour: Tour): Tour {
  const bad: string[] = [];
  const steps = tour.steps.map((s, i): TourStep => {
    if (s.panel && !PANELS.some((p) => p.id === s.panel)) bad.push(`step ${i + 1}: no panel "${s.panel}" (${PANELS.map((p) => p.id).join(', ')})`);
    if (s.do === 'type' && !s.text) bad.push(`step ${i + 1}: do type needs text`);
    const t = targetFor(s.target);
    if (!t) {
      const near = TARGETS.filter((x) => x.id.includes(s.target) || s.target.includes(x.id.replace(/\*.*/, '')))
        .slice(0, 5)
        .map((x) => x.id);
      bad.push(`step ${i + 1}: no control "${s.target}"${near.length ? ` (close: ${near.join(', ')})` : ''}; guide_targets lists them`);
      return s;
    }
    return { ...s, ...(s.panel || !t.panel ? {} : { panel: t.panel }) };
  });
  if (bad.length) throw new Error(`the tour points at what the Studio does not have:\n${bad.join('\n')}`);
  return { title: tour.title, steps };
}

const say = (w: Words | undefined) => (w ? [w.zh, w.en].filter(Boolean).join(' / ') : undefined);
const row = (t: Target) => ({
  id: t.id,
  ...(t.panel ? { panel: t.panel } : t.panels ? { panels: t.panels } : { in: t.file.replace(/^studio\/(features\/)?/, '').replace(/\.tsx$/, '') }),
  kind: t.kind,
  ...(t.label ? { label: say(t.label) } : {}),
});

export const TOUR_OPERATIONS: Operation[] = [
  {
    name: 'guide_targets',
    fr: 'FR1',
    description:
      "What a tour (show_in_studio { tour }) can point at in the Studio. With nothing: the panels and how many controls each has. With panel: that panel's controls; with q: controls whose id or label has it (中文 or English). Each control is its testID, the panel it is drawn in (or panels, when several draw it; or in, the window part such as settings or launcher), its kind (IconButton, TextField…) and the words a person sees on it. An id with * is drawn once per item: fill it in (rail-* is rail-library, rail-chat…).",
    input: {
      type: 'object',
      properties: {
        panel: { type: 'string', description: 'A panel id: its controls.' },
        q: { type: 'string', description: 'Words in the control id or label.' },
        limit: { type: 'integer', minimum: 1, maximum: 500, description: 'At most this many controls (default 120).' },
      },
    },
    run: (_ctx, i) => {
      const panels = PANELS.map((p) => ({ id: p.id, title: say(p.title), place: p.place, controls: TARGETS.filter((t) => t.panel === p.id).length }));
      if (!i.panel && !i.q) return { panels, window: TARGETS.filter((t) => !t.panel).length, hint: 'ask again with panel or q for the controls' };
      const q = (i.q as string | undefined)?.toLowerCase();
      // the panel's own controls first, then those several panels draw (a dialog's buttons, a shared row)
      const hits = TARGETS.filter(
        (t) =>
          (!i.panel || t.panel === i.panel || t.panels?.includes(i.panel as string)) &&
          (!q || t.id.includes(q) || [t.label?.en, t.label?.zh].some((w) => w?.toLowerCase().includes(q))),
      ).sort((a, b) => Number(!!a.panels) - Number(!!b.panels));
      const limit = (i.limit as number | undefined) ?? 120;
      return { total: hits.length, controls: hits.slice(0, limit).map(row) };
    },
  },
];
