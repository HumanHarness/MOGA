// Project files as data: URLs (DP9), for pages in the tab that cannot ask this origin for them: the Studio's preview
// frame and a code element's sandboxed page.
import path from 'node:path';
import { Buffer } from 'buffer';
import fs from './node/fs.ts';

const TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  js: 'text/javascript',
  mjs: 'text/javascript',
  css: 'text/css',
  json: 'application/json',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
};
/** A file's bytes as a data: URL. */
export function dataUrl(f: string): string {
  return `data:${TYPES[f.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream'};base64,${Buffer.from(fs.readFileSync(f) as Uint8Array).toString('base64')}`;
}
/** The media/… files a document names (its layers', and those a code layer's page names as /media/…). */
export function mediaPaths(v: unknown): string[] {
  const out = new Set<string>();
  for (const m of JSON.stringify(v).matchAll(/(?:^|["'(=\s/])\.?\/?(media\/[^"')\s>\\]+)/g)) out.add(m[1]!);
  return [...out];
}
/** Every media/… path in a document as a data: URL of the file's bytes. */
export function inlineMedia<T>(v: T, dir: string): T {
  const seen = new Map<string, string>();
  const walk = (x: unknown): unknown => {
    if (typeof x === 'string') {
      const m = /^\.?\/?(media\/.+)$/.exec(x);
      // a code layer's page names its files as /media/… inside its markup
      if (!m)
        return x.includes('/media/') ? x.replace(/(["'(=]\s*)\/(media\/[^"')\s>]+)/g, (_all, pre: string, rel: string) => pre + (walk(rel) as string)) : x;
      if (seen.has(m[1])) return seen.get(m[1]);
      const f = path.join(dir, m[1]);
      if (!fs.existsSync(f)) return x;
      const url = dataUrl(f);
      seen.set(m[1], url);
      return url;
    }
    if (Array.isArray(x)) return x.map(walk);
    if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, y]) => [k, walk(y)]));
    return x;
  };
  return walk(v) as T;
}
