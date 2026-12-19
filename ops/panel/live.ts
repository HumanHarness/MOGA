// What an open panel (host.ts) and an open view (view.ts) of an extension share: how the Studio hears that one changed by
// itself, and the extension's folder followed while it is worked on.
import fs from 'node:fs';
import type { PanelShown } from '../../core/panel-rpc.ts';
import type { ViewShown } from '../../core/view-rpc.ts';

/** Heard when one changed by itself (a saved file, access taken away), for the Studios on that project. */
export const onPanelChanged = new Set<(dir: string, change: { panel: PanelShown } | { view: ViewShown }) => void>();

/** A save is several writes: the folder is read once they are over. */
const SAVE_MS = 120;

/** Hears each save in the folder an extension was installed from, until the answer is called. */
export function followFolder(source: string | undefined, saved: (source: string) => void): () => void {
  if (!source || !fs.existsSync(source)) return () => {};
  let saving: NodeJS.Timeout | undefined;
  const watch = fs.watch(source, { recursive: true }, () => {
    clearTimeout(saving);
    saving = setTimeout(() => saved(source), SAVE_MS);
  });
  const stop = () => {
    clearTimeout(saving);
    watch.close();
  };
  watch.on('error', stop);
  return stop;
}
