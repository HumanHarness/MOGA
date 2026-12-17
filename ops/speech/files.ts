// The speech model's files (#1871), fetched the first time something is transcribed, never shipped with MOGA: each is
// pinned by size and sha256 and kept in the MOGA home (<home>/speech/), so later runs read it from disk. A file that
// does not arrive whole and right is refused, never used (ops/download.ts checks it before it is moved into place).
// MOGA_SPEECH_MIRROR names a copy of the same files (a folder URL holding them under their names). The tab keeps them
// in the browser's cache instead (web/src/speech-files.ts).
import fs from 'node:fs';
import path from 'node:path';
import { download, type Download } from '../download.ts';
import { home } from '../projects.ts';
import { SPEECH_FILES, type SpeechFile } from './files-list.ts';

export { SPEECH_BYTES, SPEECH_FILES, SPEECH_MODEL, type SpeechFile } from './files-list.ts';

export const speechDir = () => path.join(home(), 'speech');

const urlOf = (f: SpeechFile) => {
  const mirror = process.env.MOGA_SPEECH_MIRROR?.replace(/\/+$/, '');
  return mirror ? `${mirror}/${f.name}` : f.url;
};

/** Whether a file is here already, so nothing needs fetching. */
function here(f: SpeechFile): boolean {
  const p = path.join(speechDir(), f.name);
  return fs.existsSync(p) && fs.statSync(p).size === f.size;
}

/** Bytes still to fetch before the model can run here: 0 once every file is here. */
export async function speechBytesMissing(): Promise<number> {
  return Object.values(SPEECH_FILES)
    .filter((f) => !here(f))
    .reduce((n, f) => n + f.size, 0);
}

/** A file's bytes: from the MOGA home, fetched and checked first when it is not there yet. */
export async function speechFile(f: SpeechFile, o: { signal?: AbortSignal; onProgress?: (d: Download) => void } = {}): Promise<Uint8Array> {
  const p = path.join(speechDir(), f.name);
  if (!here(f)) {
    fs.mkdirSync(speechDir(), { recursive: true });
    await download(urlOf(f), { label: f.name, size: f.size, sha256: f.sha256, to: p, key: `speech-${f.sha256.slice(0, 16)}`, ...o });
  }
  return new Uint8Array(fs.readFileSync(p));
}
