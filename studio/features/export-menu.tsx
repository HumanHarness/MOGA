// The Exports panel's and the preview header's ways into export (features/export.tsx): the 导出 menu of
// every other way out, and the header's Export button with the queue's progress.
import { DEFAULT_ICON } from '../ui/labels';
import { Button } from '../ui/button';
import { Chip } from '../ui/chip';
import { WEB } from '../api';
import { shownComposition } from '../store';
import { open as openPanel } from '../panels';
import { t as tr } from 'nsh/i18n';
import { exportFile } from './export-files';
import { EXPORTS, openComps, openExport, openFrameExport, openLayerExport, pct, pickedLayer, renderNow, running, waiting } from './export';

/** On the web a bundle goes out as one .moga.zip file: the menu says so. */
const zipped = (label: string) => (WEB ? label.replace('.moga)', '.moga.zip)').replace('.moga）', '.moga.zip）') : label);
/** The 导出 menu: every other way out, each disabled while it has nothing to take. */
export const moreItems = () => {
  const n = openComps().length;
  return [
    { value: 'tabs', title: tr('export.render_tabs', { n }), icon: 'film' as const, disabled: n < 2 },
    { value: 'dialog', title: tr('export.render_settings'), icon: 'sliders-horizontal' as const, disabled: !shownComposition() },
    { value: 'frame', title: tr('export.frame_menu'), icon: 'image' as const, disabled: !shownComposition() },
    {
      value: 'layer',
      title: tr('export.offer_layer'),
      icon: 'layers' as const,
      disabled: !shownComposition() || !pickedLayer(),
    },
    { value: 'composition', title: zipped(tr('export.file_composition')), icon: DEFAULT_ICON, disabled: !shownComposition() },
    { value: 'project', title: tr('export.file_project'), icon: 'box' as const },
  ];
};
export function exportVia(v: string) {
  if (v === 'tabs') return renderNow(true);
  if (v === 'dialog') return openExport();
  if (v === 'frame') return openFrameExport();
  if (v === 'layer') return openLayerExport();
  if (v === 'composition') return void exportFile('composition', shownComposition());
  if (v === 'project') return void exportFile('project');
}

/** The preview header's export controls: Export opens the dialog; while the queue runs, its progress as a chip that
 * opens the Exports panel. */
export function ExportProgress() {
  return (
    <>
      <If when={running()}>
        <Chip
          label={waiting() ? tr('export.running_more', { pct: pct(running()!), n: waiting() }) : tr('export.running', { pct: pct(running()!) })}
          icon="download"
          tone="primary"
          onPress={() => openPanel(EXPORTS)}
          testID="export-progress"
        />
      </If>
    </>
  );
}

export function ExportButton() {
  return <Button variant="tonal" icon="download" label={tr('export.button')} size="sm" onPress={() => openExport()} testID="export-video" />;
}
