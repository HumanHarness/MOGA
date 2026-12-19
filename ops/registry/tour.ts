// The Studio's map for an agent: studio_map says what each panel is for, what a person can do there by feature
// (studio/onboarding/features.yml), and the controls that do it, so an agent answers "can MOGA do X, and where?" and
// points a tour (core/tour-rpc.ts) at real controls. The catalogue is read out of the Studio source by
// scripts/guide-targets.ts, which pnpm lint keeps current; checkTour holds a tour to it before show_in_studio sends it.
import catalogue from './guide-targets.json' with { type: 'json' };
import { matches, type Tour, type TourStep } from '../../core/tour-rpc.ts';
import type { Operation } from '../operation.ts';

type Words = { en?: string; zh?: string };
type Target = { id: string; panel: string | null; panels?: string[]; kind: string; label?: Words; file: string; features?: string[] };
type Panel = { id: string; title: Words; what: Words; place?: string; file: string };
type Feature = {
  id: string;
  panel: string | null;
  en: { title: string; what: string };
  zh: { title: string; what: string };
  controls: string[];
  keywords?: string[];
};
const PANELS = catalogue.panels as Panel[];
const TARGETS = catalogue.targets as Target[];
const FEATURES = catalogue.features as Feature[];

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
      bad.push(`step ${i + 1}: no control "${s.target}"${near.length ? ` (close: ${near.join(', ')})` : ''}; studio_map lists them`);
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
  ...(t.features ? { features: t.features } : {}),
});
const feature = (f: Feature) => ({
  id: f.id,
  panel: f.panel ?? 'window',
  title: `${f.zh.title} / ${f.en.title}`,
  what: `${f.zh.what} / ${f.en.what}`,
  controls: f.controls,
});
const has = (q: string, ...w: (string | undefined)[]) => w.some((x) => x?.toLowerCase().includes(q));

export const TOUR_OPERATIONS: Operation[] = [
  {
    name: 'studio_map',
    fr: 'FR1',
    description:
      "What the Studio can do and where, for answering a person's question about MOGA and for writing a tour (show_in_studio { tour }). With nothing: each panel and what it is for, and every feature (what a person does, its panel, its controls). With q (中文 or English): the features and controls that match, e.g. 导出透明视频, history, 关键帧. With panel: that panel's features and controls. A control is its testID, its panel (or panels when several draw it; or in, the window part such as settings or launcher), its kind and the words a person sees on it. An id with * is drawn once per item: fill it in (rail-* is rail-library, rail-chat…).",
    input: {
      type: 'object',
      properties: {
        panel: { type: 'string', description: 'A panel id: its features and controls.' },
        q: { type: 'string', description: 'Words to find in features (title, what, keywords) and controls (id, words).' },
        limit: { type: 'integer', minimum: 1, maximum: 500, description: 'At most this many controls (default 120).' },
      },
    },
    run: (_ctx, i) => {
      if (!i.panel && !i.q)
        return {
          panels: PANELS.map((p) => ({ id: p.id, title: say(p.title), what: say(p.what), place: p.place })),
          features: FEATURES.map(feature),
          hint: 'ask with q or panel for the controls',
        };
      const q = (i.q as string | undefined)?.toLowerCase();
      const inPanel = (p: string | null | undefined, ps?: string[]) => !i.panel || p === i.panel || !!ps?.includes(i.panel as string);
      const features = FEATURES.filter((f) => inPanel(f.panel) && (!q || has(q, f.id, f.en.title, f.en.what, f.zh.title, f.zh.what, ...(f.keywords ?? []))));
      // a matching feature brings its controls; then the panel's own controls before those several panels draw
      const named = new Set(features.flatMap((f) => f.controls));
      const hits = TARGETS.filter((t) => inPanel(t.panel, t.panels) && (!q || named.has(t.id) || has(q, t.id, t.label?.en, t.label?.zh))).sort(
        (a, b) => Number(!named.has(a.id)) - Number(!named.has(b.id)) || Number(!!a.panels) - Number(!!b.panels),
      );
      const limit = (i.limit as number | undefined) ?? 120;
      return { features: features.map(feature), total: hits.length, controls: hits.slice(0, limit).map(row) };
    },
  },
];
