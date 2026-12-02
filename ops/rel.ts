// A path inside a project as operations hand it out: relative, with forward slashes on every OS. The Studio puts it
// into URLs (/files/…, /library/…, /media/…) and documents keep it, so a project made on Windows opens on a Mac.
import path from 'node:path';

/** `to` relative to `from`, with `/` between its parts (Windows' `\` turned round). */
export const relPath = (from: string, to: string, p: path.PlatformPath = path) => p.relative(from, to).split(p.sep).join('/');

/** A stored relative path (one written on Windows may have `\`) with `/` between its parts. */
export const toSlashes = (f: string) => f.replace(/\\/g, '/');
