import { isSourceComponent } from '../../core/library.ts';
// The library's 导出: what goes out of the rows picked in it (assets.tsx), shown only while something that can go out is
// picked. Compositions render as video (the export dialog); compositions, 素材 and components each save as a file.
import { t as tr } from 'nsh/i18n';
import { Picker } from '../ui/select';
import { openExport } from './export';
import { exportFiles } from './export-files';

/** A picked row, as much of it as goes out. */
type Picked = { kind: string; name: string; project?: unknown; inline?: unknown };

/** What of the picked rows can go out: compositions as video, and compositions, 素材 and components each as a file
 * (a component packed as a package). The project's own only; what another project has goes out from there. */
export const outOf = (rows: Picked[]) => {
  const own = rows.filter((r) => !r.project && !r.inline && !isSourceComponent(r));
  return {
    comps: own.filter((r) => r.kind === 'composition').map((r) => r.name),
    files: own.filter(
      (r): r is Picked & { kind: 'composition' | 'asset' | 'component' } => r.kind === 'composition' || r.kind === 'asset' || r.kind === 'component',
    ),
  };
};
export function exportVia(rows: Picked[], v: string) {
  const o = outOf(rows);
  if (v === 'video') return openExport(o.comps);
  void exportFiles(o.files);
}

/** 导出, beside 添加素材 while something that can go out is picked (Shift or ⌘ picks more): each way says how many it
 * takes. What the whole project does is the control bar's 工程 menu. */
export function ExportPicked(props: { rows: Picked[] }) {
  const o = () => outOf(props.rows);
  const n = () => o().files.length;
  const video = () => (o().comps.length > 1 ? tr('library.export_as_video', { n: o().comps.length }) : tr('library.export_as_video_one'));
  return (
    <If when={n() > 0}>
      <Picker
        outlined
        lead="download"
        label={tr('library.export_picked', { n: n() })}
        placeholder={tr('library.export_picked', { n: n() })}
        value={null}
        items={[
          ...(o().comps.length ? [{ value: 'video', title: video(), icon: 'film' as const }] : []),
          {
            value: 'files',
            title: n() > 1 ? tr('library.export_as_files', { n: n() }) : tr('library.export_as_file_one'),
            icon: 'box' as const,
          },
        ]}
        onChange={(v) => exportVia(props.rows, v)}
        wide
        testID="library-export"
      />
    </If>
  );
}
