// The moga-format Wasm in the web version (web/vite.config.ts aliases ops/format-load.ts here): the engine's own TSX
// reader, so live sync reads compositions as their trees here as on the desktop (ops/tsx-parse.ts,
// docs/decisions/web.md#tsx). Its bytes load before a project's first operation (web/src/moga.ts) or when its sync
// starts (through core/sync-patch.ts tsxReady), not with the page.
import { initSync } from '../../../engine/format/dist/moga_format.js';

let ready = false;
let loading: Promise<void> | null = null;

export const formatReady = () => ready;

/** Loads the module once; never rejects (a tab whose reader failed to load holds its TSX files, saying so). */
export function loadFormat(): Promise<void> {
  return (loading ??= import('../../../engine/format/dist/moga_format_bytes.js')
    .then((m) => {
      const b64 = m.default;
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      initSync({ module: bytes });
      ready = true;
    })
    .catch((e: unknown) => console.warn('[moga] TSX parser', e)));
}
