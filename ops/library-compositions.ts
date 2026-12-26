import type { LibraryRow } from '../core/library.ts';
import type { Layer } from '../core/types.ts';
import { labelsOf } from './labels.ts';
import type { Project } from './project.ts';

/** The compositions defined in this document share its library folder. Each referenced document lists its own. */
export function inlineLibraryRows(project: Project, composition: string, folder: string): LibraryRow[] {
  const groups = new Map(project.compiled({ composition }).groups.map((g) => [g.id, g]));
  const rows: LibraryRow[] = [];
  function visit(elements: Layer[], parent: string) {
    for (const el of elements) {
      if (el.type !== 'composition' || !el.elements) continue;
      const g = groups.get(el.id);
      if (!g) continue;
      rows.push({
        kind: 'composition',
        name: `${composition}#${el.id}`,
        title: el.name || el.id,
        detail: `${composition}${parent ? ' / ' + parent : ''} · ${el.id}`,
        duration: g.end - g.start,
        folder,
        tags: [],
        ...labelsOf(el),
        inline: { composition, parent, element: el.id, start: g.start },
      });
      visit(el.elements, el.id);
    }
  }
  visit(project.get('compositions', composition).elements ?? [], '');
  return rows;
}
