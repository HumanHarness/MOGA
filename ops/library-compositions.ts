import type { LibraryRow } from '../core/library.ts';
import { findElement, isGroup } from '../core/core.ts';
import type { Layer } from '../core/types.ts';
import { labelsOf } from './labels.ts';
import type { Project } from './project.ts';
import { coded } from '../core/error-code.ts';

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

/** Reads the definition identified by the library row, including its own elements. */
export function compositionSource(project: Project, name: string) {
  const separator = name.indexOf('#');
  const owner = separator < 0 ? name : name.slice(0, separator);
  const doc = project.get('compositions', owner);
  const element = separator < 0 ? null : findElement(doc, name.slice(separator + 1))?.el;
  if (separator >= 0 && (!element || !isGroup(element))) throw coded('composition/missing', { name }, `no composition "${name}"`);
  return {
    kind: 'composition',
    name,
    title: element ? element.name || element.id : doc.meta?.title || owner,
    format: 'code' as const,
    language: 'json',
    text: JSON.stringify(element ?? doc, null, 2),
    path: `compositions/${owner}.json${element ? ' · ' + element.id : ''}`,
  };
}
