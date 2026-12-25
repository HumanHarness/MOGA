// The media file a note or a mark is on: named by its path, as a person and an agent read it, and kept with its id
// (library/media.json), so that a file moved here or by another device keeps what was said on it, whichever of the two
// came first. The path read is where the id's file is now.
import type { Example } from '../core/library.ts';
import { idOf, mediaTable } from './media-ids.ts';

const ON = /^(media|reference):([^]*)$/;

/** As it is written: with the id of the file it names, when that has one. */
export function withFile(dir: string, e: Example): Example {
  const path = ON.exec(e.on ?? '')?.[2] ?? e.reference;
  const file = path && idOf(dir, path);
  return file && file !== e.file ? { ...e, file } : e;
}

/** As it is read: naming its file where it is now. */
export function onFile(dir: string, e: Example): Example {
  const path = e.file && mediaTable(dir)[e.file]?.path;
  if (!path) return e;
  const kind = ON.exec(e.on ?? '')?.[1];
  if (kind) return e.on === `${kind}:${path}` ? e : { ...e, on: `${kind}:${path}` };
  return e.reference && e.reference !== path ? { ...e, reference: path } : e;
}
