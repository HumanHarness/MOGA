// The Exports panel's files (features/export.tsx has the videos): what goes out written at once rather than rendered in
// the queue, listed beside the videos. Also the panel's name and the keys both lists' rows share.
import { t as tr } from 'nsh/i18n';
import { errorWords } from './error-words';
import { rpc, WEB } from '../api';
import type { RpcInput } from '../../core/operation-rpc.ts';
import { info, tellError } from '../store';
import { open as openPanel } from '../panels';
import { here, scoped } from '../scope';
import { deliverExport, fileName } from './export-delivery';
import { exportDestination } from './folder';

export const EXPORTS = 'exports';

let seq = 0; // row keys, videos and files alike: unique across windows
export const nextKey = () => ++seq;
export const titleOf = (name: string) => info()?.compositions.find((c) => c.name === name)?.title ?? name;
/** The time now, HH:MM, as a row says when it was asked for. */
export const clock = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/** What goes out as a file rather than a video: a frame as a picture (`export_frame`), a composition or an asset as a .moga folder another project imports
 * (`export_item`; on the web a .moga.zip file, since a page can only download files), a project component as a .mogapkg (`pack_component`), or the whole project as one .moga file
 * (`pack_project`). Each is written at once, so the list shows it done (or failed) beside the videos. */
type FileKind = 'composition' | 'asset' | 'component' | 'project' | 'frame';
export type FileEntry = {
  key: number;
  kind: FileKind;
  /** What `exportFile` was given: the composition, the asset or the component tag ('' for the project). */
  name: string;
  /** What was exported: the composition's title, the asset's or the component's name, the project's. */
  title: string;
  /** The file's name, as the row shows it. */
  file: string;
  status: 'running' | 'done' | 'failed';
  out?: string;
  bytes?: number;
  at: string;
  error?: string;
  /** A frame: what export_frame was asked, so a retry writes it again. */
  frame?: RpcInput<'export_frame'>;
};
export const files = scoped<FileEntry[]>([]);
const patchFile = (key: number, p: Partial<FileEntry>) => files.update((q) => q.map((e) => (e.key === key ? { ...e, ...p } : e)));
export const KIND: Record<FileKind, () => string> = {
  composition: () => tr('export.kind_composition'),
  asset: () => tr('export.kind_asset'),
  component: () => tr('export.kind_component'),
  project: () => tr('export.kind_project'),
  frame: () => tr('export.kind_image'),
};
export const exportFile = (kind: Exclude<FileKind, 'frame'>, name = '') => exportFiles([{ kind, name }]);

/** A single picker covers the entire library selection. */
export async function exportFiles(items: { kind: Exclude<FileKind, 'frame'>; name: string }[]) {
  const w = here();
  try {
    const dest = await exportDestination();
    if (!dest) return;
    for (const item of items) await w.run(() => writeFileExport(item.kind, item.name, dest));
  } catch (e) {
    w.run(() => tellError(errorWords(e), e));
  }
}

async function writeFileExport(kind: Exclude<FileKind, 'frame'>, name: string, dest: { to?: string }) {
  const w = here();
  const key = nextKey();
  const title = kind === 'composition' ? titleOf(name) : kind === 'project' ? (info()?.name ?? '') : name;
  files.update((q) => [
    ...q,
    {
      key,
      kind,
      name,
      title,
      file: kind === 'component' ? `${name}.mogapkg` : `${name || title}.moga${WEB && kind !== 'project' ? '.zip' : ''}`,
      status: 'running',
      at: clock(),
    },
  ]);
  openPanel(EXPORTS);
  try {
    let out: string;
    let bytes: number | undefined;
    if (kind === 'composition' || kind === 'asset')
      ({ bundle: out, bytes } = await rpc('export_item', { kind, name, ...dest, ...(WEB ? { zip: true } : {}) }, w));
    else if (kind === 'component') {
      ({ file: out, bytes } = await rpc('pack_component', { tag: name, ...dest }, w));
    } else ({ file: out, bytes } = await rpc('pack_project', dest, w));
    await w.run(() => deliverExport(out));
    w.run(() => patchFile(key, { status: 'done', out, bytes, file: fileName(out) }));
  } catch (e) {
    w.run(() => patchFile(key, { status: 'failed', error: (e as Error).message }));
  }
}

/** One frame as a picture (export_frame), written at once into the folder chosen and listed with the files. */
export async function writeFrame(input: RpcInput<'export_frame'>, title: string, file: string) {
  const w = here();
  const key = nextKey();
  files.update((q) => [...q, { key, kind: 'frame', name: input.composition, title, file, status: 'running', at: clock(), frame: input }]);
  openPanel(EXPORTS);
  try {
    // perf: on click (a picture the person asked to export)
    const r = await rpc('export_frame', input, w);
    await w.run(() => deliverExport(r.out));
    w.run(() => patchFile(key, { status: 'done', out: r.out, bytes: r.bytes, file: fileName(r.out) }));
  } catch (e) {
    w.run(() => patchFile(key, { status: 'failed', error: (e as Error).message }));
  }
}
/** A failed picture written again, as it was asked. */
export function retryFrame(f: FileEntry) {
  if (!f.frame) return;
  files.update((q) => q.filter((x) => x.key !== f.key));
  void writeFrame(f.frame, f.title, f.file);
}
