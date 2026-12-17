// A path inside a project as operations hand it out: relative, with forward slashes on every OS. The Studio puts it
// into URLs (/files/…, /library/…, /media/…) and documents keep it, so a project made on Windows opens on a Mac.
import path from 'node:path';

/** `to` relative to `from`, with `/` between its parts (Windows' `\` turned round). */
export const relPath = (from: string, to: string, p: typeof path = path) => p.relative(from, to).split(p.sep).join('/');

/** A stored relative path (one written on Windows may have `\`) with `/` between its parts. */
export const toSlashes = (f: string) => f.replace(/\\/g, '/');

/** A folder or file import_file is still copying under media/ (<name>.part-<pid>) or an old folder a replace moved
 * aside (<name>.old-<pid>): never listed, described to the agent or uploaded, so half a model is never seen
 * (formal/note-files: NoHalfCopySeen). */
export const halfCopy = (name: string) => /\.(?:part|old)-\d+$/.test(name);
