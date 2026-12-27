import { t as tr } from 'nsh/i18n';
import { holdsNodes, type TsxEl } from '../../core/tsx-tree.ts';
import { here } from '../scope';
import { rpc, stillInProject } from '../api';
import { tellError } from '../store';
import { askFirst } from '../ui/ask';
import type { MenuEntries } from '../ui/menu';
import { exportDestination } from './folder';
import { deliverExport } from './export-delivery';
import { startPublishLayer } from './publish';
import { openSavePreset } from './save-preset';
import { editsAnswered, tsxState } from './tsx-open';
import { errorWords } from './error-words';

/** An element as a package: exported to a file, or shared. A layer's nodes, or a video's or an image's effects, also go
 * alone, as a preset for other layers: to a file, or into the project. The menu has these while the file is read again or an edit is on its way too:
 * each reads the project's file once the edits made so far are in it, and stops if the window has gone to another
 * project by then. */
export function layerMenu(layer: TsxEl): MenuEntries {
  const element = layer.id;
  const { phase, path } = tsxState();
  const composition = /^compositions\/(.+)\.tsx$/.exec(path ?? '')?.[1];
  if (!composition || phase !== 'ready') return [];
  const pick = { composition, element };
  const w = here();
  const current = stillInProject(w);
  async function prepare(publish: boolean) {
    try {
      await editsAnswered(w);
      if (!current()) return;
      const plan = await rpc('layer_dependencies', pick, w);
      if (!current()) return;
      const selection = { ...pick, expected: plan.revision };
      const body = tr('publish.includes_layer', { items: [...plan.layers, ...plan.dependencies].join(tr('publish.items_join')) });
      if (publish) return w.run(() => startPublishLayer(selection, body));
      if ((plan.layers.length > 1 || plan.dependencies.length) && !(await w.run(() => askFirst({ title: element, body, action: tr('publish.export_layer') }))))
        return;
      const dest = await w.run(() => exportDestination());
      if (!dest || !current()) return;
      const { file } = await rpc('pack_layer', { ...selection, ...dest }, w);
      await w.run(() => deliverExport(file));
    } catch (e) {
      w.run(() => tellError(errorWords(e), e));
    }
  }
  return [
    { label: tr('publish.export_layer'), icon: 'download', testID: 'export-layer', onSelect: () => void prepare(false) },
    ...(holdsNodes(layer)
      ? [
          { label: tr('graph.preset_export'), icon: 'download' as const, testID: 'export-preset', onSelect: () => openSavePreset(path!, layer, 'export') },
          { label: tr('graph.preset_save_as'), icon: 'bookmark' as const, testID: 'save-preset', onSelect: () => openSavePreset(path!, layer, 'save') },
        ]
      : []),
    { label: tr('publish.share_layer'), icon: 'cloud-upload', testID: 'publish-layer', onSelect: () => void prepare(true) },
  ];
}
