// The faces the engine draws a stage's words with (runtime/engine-stage.ts): read from the stylesheets of the stage, of
// the packs and of the project, and handed to the engine once each.
import type { EngineClient } from './engine-client.ts';
import { fromBase64 } from '../core/base64.ts';
import { served } from './app-fetch.ts';
import { stageStyles, sourceChars, coversSource } from './stage-fonts.ts';

export type PackageFonts = { css: string; files: Record<string, string> };
type Face = {
  family: string;
  weight: number | null;
  italic: boolean;
  ranges: [number, number][];
  url?: string;
  base64?: string;
};

/** Each sheet's text as last added: a sheet that changes (the project's, when a font is added to it) is added again. */
const sheetsAdded = new Map<string, string>();
let stageSheets: Promise<string[]> | undefined;
const shipped = new Map<string, Promise<Face[]>>();
const facesAdded = new Map<string, Promise<void>>();

async function readFaces(e: EngineClient, href: string, fonts?: PackageFonts) {
  const css = fonts?.css ?? (await (await fetch(href, { cache: 'no-store' })).text());
  if (sheetsAdded.get(href) === css) return [];
  const faces = (await e.ask<Face[]>({ op: 'faces', css })).answer;
  if (!shipped.has(href)) sheetsAdded.set(href, css);
  return faces;
}

export async function addSheet(e: EngineClient, href: string, fonts?: PackageFonts, chars?: Set<number>) {
  let pending = chars && shipped.get(href);
  if (!pending) {
    pending = readFaces(e, href, fonts);
    if (chars) {
      shipped.set(href, pending);
      pending.catch(() => shipped.delete(href));
    }
  }
  const faces = await pending;
  await Promise.all(
    faces.map(async (f) => {
      if (chars && !coversSource(f.ranges, chars)) return;
      // a sheet added again (it changed) hands in only its new faces
      const key = `${href}|${f.family}|${f.url ?? f.base64?.length}|${f.weight}|${f.italic}|${f.ranges.join()}`;
      const loading = facesAdded.get(key);
      if (loading) return loading;
      const data = f.base64 ?? fonts?.files[f.url?.replace(/^\.\//, '') ?? ''];
      if (fonts && (!data || typeof data !== 'string')) return;
      const load = (async () => {
        const bytes = data ? fromBase64(data) : new Uint8Array(await (await fetch(new URL(f.url!, new URL(href, document.baseURI)))).arrayBuffer());
        await e.ask(
          {
            op: 'font',
            family: f.family,
            ranges: f.ranges,
            weight: f.weight ?? undefined,
            italic: f.italic,
          },
          bytes,
        );
      })();
      facesAdded.set(key, load);
      try {
        await load;
      } catch (error) {
        facesAdded.delete(key);
        throw error;
      }
    }),
  );
}

/** The stage's faces (the stylesheets runtime/stage.html links) and the packs'. */
export async function addFonts(e: EngineClient, sheets: string[], files: Record<string, string>) {
  if (!stageSheets) {
    const page = new URL('./stage.html', document.baseURI);
    stageSheets = fetch(page)
      .then((r) => {
        // without it every word in a shipped face is missing: said as what stopped the load, never drawn without
        if (!r.ok) throw new Error(`the list of the shipped faces could not be read (${r.status} ${page.pathname})`);
        return r.text();
      })
      .then((html) => stageStyles(html, page));
    stageSheets.catch(() => {
      stageSheets = undefined;
    });
  }
  const chars = served() ? undefined : sourceChars(files);
  for (const href of await stageSheets) await addSheet(e, href, undefined, chars).catch(() => {});
  // the packs' and the project's, each time: the project's changes as fonts are added to it
  for (const href of sheets) {
    // Vite gives each pack stylesheet a content address. The desktop serves the original path.
    const pack = !served() && /^\/engine\/library\/([^/]+)\/fonts\.css$/.exec(href);
    const url = pack ? new URL(`../engine/library/${pack[1]}/fonts.css`, import.meta.url).href : href;
    await addSheet(e, url).catch(() => {});
  }
}
