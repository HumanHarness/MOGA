// What a double press on an element opens, from the frame, a list or a menu: the element alone, a nested composition as
// it is placed here. The composition it places opens by its own name, 打开源合成
// ([decision](docs/decisions/studio.md#only-compositions-open)).
import { untracked } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { info } from '../store';
import { findElement } from '../../core/tsx-attr.ts';
import { importedFile } from '../../core/tsx-tree.ts';
import { aloneId, openAlone } from './alone';
import { openComposition } from './open-composition';
import { tsxOpen } from './tsx-open';

/** The composition an element of the TSX file in front places, by the file its tag is imported from; undefined for any
 * other element, a component of the project's too. */
export function sourceComposition(layer: string): string | undefined {
  const file = tsxOpen();
  const at = file && findElement(file.tree, layer);
  if (!at || 'why' in at) return undefined;
  const from = importedFile(file.tree, file.path, at.el.tag);
  return info()?.compositions.find((c) => `compositions/${c.name}.tsx` === from)?.name;
}
/** The menu entry that opens the composition an element places, where its contents are edited for every use. */
export function sourceEntry(layer: string) {
  const name = untracked(() => sourceComposition(layer));
  return !!name && { label: tr('preview.open_source'), icon: 'external-link' as const, testID: 'open-source', onSelect: () => openComposition(name) };
}
/** Whether there is anything to open: not the element already alone in the tab in front. */
export const opensLayer = (layer: string) => !!tsxOpen() && aloneId() !== layer;
export function openLayer(layer: string) {
  if (opensLayer(layer)) openAlone(layer);
}
