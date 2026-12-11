// How a file of the project becomes a URL on `moga serve`. Operations hand out paths relative to the project
// (media/a.png, library/examples/x.png, out/stills/y.png); one saved on Windows may say out\stills\y.png. Each part is
// percent-encoded on its own, so spaces, Chinese, # and ? stay part of the name.

/** A project path as a URL path: `/` between its parts, each part encoded. */
export const urlPath = (p: string) =>
  p
    .split(/[\\/]+/)
    .filter(Boolean)
    .map(encodeURIComponent)
    .join('/');

/** A rendered file under out/ as the server hands it out: at /files/, out/ taken off. */
export const outPath = (p: string) => `files/${urlPath(p.replace(/^[\\/]*out(?=[\\/])/, ''))}`;

/** A file's bytes as base64, for an operation that takes a file's data (a dropped or picked file, a .moga). */
export function base64(bytes: Uint8Array) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Join a filename to the absolute folder the native picker returned, including drive and share roots. */
export const exportPath = (folder: string, name: string) => folder.replace(/[\\/]+$/, '') + (/^(?:[A-Za-z]:|\\\\)/.test(folder) ? '\\' : '/') + name;
