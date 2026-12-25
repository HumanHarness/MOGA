// Project files as data: URLs (DP9), for a code element's sandboxed page in the phone app's preview, which cannot ask
// this origin for them.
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
function dataUrl(f: string): string {
  return `data:${TYPES[f.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream'};base64,${Buffer.from(fs.readFileSync(f) as Uint8Array).toString('base64')}`;
}
/** The media/… files a document names (its layers', and those a code layer's page names as /media/…). */
export function mediaPaths(v: unknown): string[] {
  const out = new Set<string>();
  for (const m of JSON.stringify(v).matchAll(/(?:^|["'(=\s/])\.?\/?(media\/[^"')\s>\\]+)/g)) out.add(m[1]!);
  return [...out];
}
/** Every media/… path in a document as a data: URL of the file's bytes. */
function inlineMedia<T>(v: T, dir: string): T {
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
/** A code element's page in a document with the files it names under /media/ as data: URLs: the page is of no origin
 * (sandboxed), so the service worker that serves this origin's /media/ never sees what it asks for. */
export function inlineCode<T>(v: T, dir: string, changed?: () => void): T {
  if (Array.isArray(v)) return v.map((x) => inlineCode(x, dir, changed)) as T;
  if (!v || typeof v !== 'object') return v;
  const o = v as { type?: unknown; props?: { html?: unknown } };
  if (o.type === 'code' && typeof o.props?.html === 'string') {
    const html = inlineMedia(o.props.html, dir);
    if (html !== o.props.html) changed?.();
    return { ...o, props: { ...o.props, html } } as T;
  }
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, inlineCode(x, dir, changed)])) as T;
}
