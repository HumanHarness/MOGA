import { t as tr } from 'nsh/i18n';
import { outUrl, rpc, WEB } from '../api';
import { here, scoped } from '../scope';
import { info, tellError } from '../store';
import { saveFile } from './save-file';
import { errorWords } from './error-words';

export const exportSuccess = scoped<{ text: string; path?: string } | null>(null);
export const fileName = (path: string) => path.split(/[\\/]/).pop()!;

export const reveal = (path: string) => {
  const w = here();
  return rpc('reveal', { path }, w).catch((e: Error) => w.run(() => tellError(errorWords(e), e)));
};

/** The bytes of what an operation wrote, on the web. */
export async function writtenBytes(path: string): Promise<Blob> {
  // Packages return an absolute path in the tab's project filesystem. Render and HTML return out/… .
  const dir = info()?.dir;
  const relative = dir && path.startsWith(dir + '/') ? path.slice(dir.length + 1) : path;
  const res = await fetch(outUrl(relative));
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`.trim());
  return res.blob();
}

/** The operation has finished writing. In a browser the download must also succeed before showing success. */
export async function deliverExport(path: string, inline?: () => Blob) {
  const w = here();
  if (!WEB) {
    exportSuccess.set({ path, text: tr('export.saved_at', { path }) });
    return;
  }
  const name = fileName(path);
  saveFile(name, inline ? inline() : await writtenBytes(path));
  w.run(() => exportSuccess.set({ text: tr('export.downloaded', { file: name }) }));
}
