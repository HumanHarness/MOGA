// Colour labels and composition icons (core/labels.ts) where the Studio reads them: a composition's in info and the
// library, each inline composition's on the timeline, and every library row's colour by its kind.
import { DEFAULT_ICON, DEFAULT_LABEL, KIND_LABEL, componentLook, isCompositionIcon, isLabel, type Label } from '../core/labels.ts';
import { isTrackComposition } from '../core/tracks.ts';
import type { Doc } from '../core/types.ts';
import * as projects from './projects.ts';
import { projectSchemas } from './components.ts';
import type { Project } from './project.ts';

export type Labelled = { label?: Label; icon?: string };
/** A composition's label and icon (or an inline one's), the defaults for none or one not on the list. */
export const labelsOf = (o: { label?: unknown; icon?: unknown } | undefined, tracks = false): Required<Labelled> => ({
  label: isLabel(o?.label) ? o.label : DEFAULT_LABEL,
  icon: isCompositionIcon(o?.icon) ? o.icon : tracks ? 'track-composition' : DEFAULT_ICON,
});

type Row = Labelled & { kind: string; name: string; media?: string; project?: { id: string }; inline?: unknown; tsx?: string };
/**
 * Gives each library row its colour: a composition its own label and icon (from this project or the other one it is
 * in), an asset its type's, a component, a video, a picture or a sound its kind's. Returns the rows.
 */
export function labelRows<R extends Row>(rows: R[], here: Project, others: Project[]): R[] {
  const by = new Map(others.map((o) => [projects.idOf(o.dir), o]));
  const schemas = new Map<string, ReturnType<typeof projectSchemas>>();
  const schemasOf = (dir: string) => schemas.get(dir) ?? (schemas.set(dir, projectSchemas(dir)), schemas.get(dir)!);
  for (const r of rows) {
    if (r.kind === 'composition') {
      // an inline layer keeps the default look; one in TSX came with its own (ops/registry/tsx.ts tsxRows)
      if (r.inline || r.tsx) continue;
      const p = r.project ? by.get(r.project.id) : here;
      const doc = p?.get('compositions', r.name) as Doc | undefined;
      Object.assign(r, labelsOf(doc?.meta, !!doc && isTrackComposition(doc)));
    } else if (r.kind === 'asset') {
      const l = KIND_LABEL[String((r.project ? by.get(r.project.id) : here)?.get('assets', r.name)?.type ?? '')];
      if (l) r.label = l;
    } else if (r.kind === 'component') {
      // its schema's own label and icon (x-moga-label, x-moga-icon), else teal and the component mark
      const p = r.project ? by.get(r.project.id) : here;
      Object.assign(r, componentLook(p ? schemasOf(p.dir)[r.name] : undefined));
    } else if (r.kind === 'reference' || r.kind === 'media') {
      const l = KIND_LABEL[r.media ?? ''];
      if (l) r.label = l;
    }
  }
  return rows;
}
