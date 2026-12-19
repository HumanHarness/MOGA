// What an open panel (host.ts) and an open view (view.ts) of an extension share: how the Studio hears that one changed by
// itself, and the extension's folder followed while it is worked on.
import fs from 'node:fs';
import path from 'node:path';
import type { PanelShown } from '../../core/panel-rpc.ts';
import type { ViewShown } from '../../core/view-rpc.ts';

/** Heard when one changed by itself (a saved file, access taken away), for the Studios on that project. */
export const onPanelChanged = new Set<(dir: string, change: { panel: PanelShown } | { view: ViewShown }) => void>();

/** How often the folder is looked at. A save is several writes: it is read once two looks in a row are alike. */
const LOOK_MS = 200;
/** The most entries one look reads: an extension holds far fewer (ops/extensions.ts), and refuses a larger folder itself. */
const ENTRIES = 2000;

/** Each file's name, size and time, as one text. */
function stamp(dir: string): string {
  const out: string[] = [];
  const walk = (at: string) => {
    for (const d of fs.readdirSync(at, { withFileTypes: true })) {
      if (d.name.startsWith('.') || d.name === 'node_modules' || out.length >= ENTRIES) continue;
      const file = path.join(at, d.name);
      if (d.isDirectory()) {
        walk(file);
        continue;
      }
      const s = fs.lstatSync(file);
      out.push(`${file} ${s.size} ${s.mtimeMs} ${s.ino}`);
    }
  };
  try {
    walk(dir);
  } catch {
    // moved or half replaced: the next look finds it
    return '';
  }
  return out.sort().join('\n');
}

/** Hears each save in the folder an extension was installed from, until the answer is called. It looks at the files itself:
 * a Mac's recursive fs.watch drops some events when much is written at once (docs/decisions/sync.md), and the save it
 * drops would never show. */
export function followFolder(source: string | undefined, saved: (source: string) => void): () => void {
  if (!source || !fs.existsSync(source)) return () => {};
  let heard = stamp(source);
  let last = heard;
  const timer = setInterval(() => {
    const now = stamp(source);
    if (now && now === last && now !== heard) {
      heard = now;
      saved(source);
    }
    last = now;
  }, LOOK_MS);
  timer.unref();
  return () => clearInterval(timer);
}
