// How many decoded pictures the stage may hold ahead of the playhead (runtime/baked.ts), by device: WeftCut keeps an
// eighth of the machine's memory up to 512 MiB for its frame cache; a page shares its tab with the whole Studio, and an
// iPad's WebKit ends a page that holds too much without a word, so the page takes far less, and less again on a device
// whose page was ended while baked frames played.
//   Chromium (desktop, Android): navigator.deviceMemory (GiB, capped at 8 by the browser) / 32, so 256 MiB on 8 GiB.
//   iPad 64 MiB, iPhone 32 MiB: WebKit tells a page nothing of the device's memory.
//   Any other browser on a computer: 192 MiB.
// A page ended while baked frames played (its mark left behind) halves the budget, up to three times; three clean
// stretches in a row double it back.
const MiB = 1 << 20;
const LIVE = 'moga.baked.live';
const STEP = 'moga.baked.step';
const CLEAN = 'moga.baked.clean';

const store = (() => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
})();
const num = (k: string) => Number(store?.getItem(k) ?? 0) || 0;
const put = (k: string, v: number | string) => {
  try {
    store?.setItem(k, String(v));
  } catch {
    // a full or blocked store keeps the budget as it is
  }
};

if (store?.getItem(LIVE)) {
  store.removeItem(LIVE);
  put(STEP, Math.min(3, num(STEP) + 1));
  put(CLEAN, 0);
}

export function deviceTier(nav: Partial<Navigator> & { deviceMemory?: number } = globalThis.navigator ?? {}): { tier: string; bytes: number } {
  const ua = nav.userAgent ?? '';
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && (nav.maxTouchPoints ?? 0) > 1)) return { tier: 'ipad', bytes: 64 * MiB };
  if (/iPhone|iPod/.test(ua)) return { tier: 'iphone', bytes: 32 * MiB };
  if (nav.deviceMemory) return { tier: `${nav.deviceMemory}gb`, bytes: Math.max(24 * MiB, Math.min(256 * MiB, (nav.deviceMemory * 1024 * MiB) / 32)) };
  return { tier: 'desktop', bytes: 192 * MiB };
}

/** The budget for pictures w×h at fps: how many to hold ahead, and the scale to decode them at (from 1 down to 0.5) so
 * that half a second fits. */
export function frameBudget(w: number, h: number, fps: number, nav?: Parameters<typeof deviceTier>[0]) {
  const { tier, bytes: full } = deviceTier(nav);
  const bytes = full / 2 ** num(STEP);
  const half = Math.max(1, Math.ceil(fps / 2));
  const scale = Math.max(0.5, Math.min(1, Math.sqrt(bytes / (half * w * h * 4))));
  const frames = Math.max(1, Math.min(fps, Math.floor(bytes / (w * h * 4))));
  return { tier, bytes, frames, scale };
}

/** What a budget becomes on this device after its page was ended while playing: halved once for each time, up to three. */
export const afterKills = (bytes: number) => bytes / 2 ** num(STEP);

/** A baked stretch is playing: if the page is ended now, the next one holds less. */
export function bakedPlaying() {
  put(LIVE, 1);
}
/** It ended cleanly. */
export function bakedPlayed() {
  if (!store?.getItem(LIVE)) return;
  store.removeItem(LIVE);
  const clean = num(CLEAN) + 1;
  if (clean >= 3 && num(STEP) > 0) {
    put(STEP, num(STEP) - 1);
    put(CLEAN, 0);
  } else put(CLEAN, clean);
}
globalThis.addEventListener?.('pagehide', bakedPlayed);
