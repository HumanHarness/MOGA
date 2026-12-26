import { t as tr } from 'nsh/i18n';
import type { TsxEl } from '../../core/tsx-tree.ts';
import { here } from '../scope';
import { rpc } from '../api';
import { tellError } from '../store';
import { askFirst } from '../ui/ask';
import type { MenuEntries } from '../ui/menu';
import { exportDestination } from './folder';
import { deliverExport } from './export-delivery';
import { startPublishLayer } from './publish';
import { openSavePreset } from './save-preset';
import { tsxState } from './tsx-open';
import { shownPhase } from './tsx-phase';
import { errorWords } from './error-words';

/** An element as a package: exported to a file, or shared. A `<Layer>`'s nodes also go alone, as a preset for other
 * layers: to a file, or into the project. */
export function layerMenu(layer: TsxEl): MenuEntries {
  const element = layer.id;
  const state = tsxState();
  const { path } = state;
  const composition = /^compositions\/(.+)\.tsx$/.exec(path ?? '')?.[1];
  // an edit not yet written would be missing from the package; the file being read again keeps nothing back
  if (!composition || shownPhase(state) !== 'ready') return [];
  const pick = { composition, element };
  const w = here();
  async function prepare(publish: boolean) {
    try {
      const plan = await rpc('layer_dependencies', pick, w);
      const selection = { ...pick, expected: plan.revision };
      const body = tr('publish.includes_layer', { items: [...plan.layers, ...plan.dependencies].join(tr('publish.items_join')) });
      if (publish) return w.run(() => startPublishLayer(selection, body));
      if ((plan.layers.length > 1 || plan.dependencies.length) && !(await w.run(() => askFirst({ title: element, body, action: tr('publish.export_layer') }))))
        return;
      const dest = await w.run(() => exportDestination());
      if (!dest) return;
      const { file } = await rpc('pack_layer', { ...selection, ...dest }, w);
      await w.run(() => deliverExport(file));
    } catch (e) {
      w.run(() => tellError(errorWords(e), e));
    }
  }
  return [
    { label: tr('publish.export_layer'), icon: 'download', testID: 'export-layer', onSelect: () => void prepare(false) },
    ...(layer.tag === 'Layer'
      ? [
          { label: tr('graph.preset_export'), icon: 'download' as const, testID: 'export-preset', onSelect: () => openSavePreset(path!, layer, 'export') },
          { label: tr('graph.preset_save_as'), icon: 'bookmark' as const, testID: 'save-preset', onSelect: () => openSavePreset(path!, layer, 'save') },
        ]
      : []),
    { label: tr('publish.share_layer'), icon: 'cloud-upload', testID: 'publish-layer', onSelect: () => void prepare(true) },
  ];
}
