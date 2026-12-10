// The published seconds of the current preview variant. The latest requested frame owns the canvas.
// A missing file, pending decoder or late frame leaves the stage free to paint that time live.
import { bakeSegmentKeyer, bakeSeconds, opaqueBake } from '../core/bake-key.ts';
import type { Compiled } from '../core/types.ts';
import { Footage, fetchFile, served } from './footage.ts';
import { canAsk } from './app-fetch.ts';
import { motionLevel } from './depth.ts';
import { bakeScaleOf } from '../core/bake-scale.ts';
import { bakedPlayed, bakedPlaying, frameBudget } from './frame-budget.ts';

type Index = { version: 3; segments: string[] };
const LOOK_MS = 1000;

export function bakedPlayer(
  stage: HTMLElement,
  local: (src: string) => string,
  previewScale: () => number,
  repaint: () => void,
  report: (second: number, key: string, ok: boolean) => void,
) {
  let bakeScale = 1;
  let fps = 30;
  let compiled: { c: Compiled; theme: string; group: string } | null = null;
  let keys: string[] = [];
  let have = new Set<string>();
  let looked = 0;
  let lookup = 0;
  let checking = false;
  let wanted = -1;
  let drawn = -1;
  let canvas: HTMLCanvasElement | null = null;
  // Stage-local references to exact displayed samples. The decoder keeps ownership of its handle.
  const hot = new Map<number, { frame: VideoFrame; charge: number }>();
  let limit = 0;
  let canClone = true;
  let bytes = 0;
  function forget(n: number) {
    const entry = hot.get(n)!;
    entry.frame.close();
    bytes -= entry.charge;
    hot.delete(n);
  }
  function clearHot() {
    for (const n of hot.keys()) forget(n);
  }
  function forgetSecond(s: number) {
    for (const n of hot.keys()) if (Math.floor(n / fps) === s) forget(n);
  }
  function remember(n: number, frame: VideoFrame) {
    // Only charge layouts known for the baked segments. An opaque surface stays with its decoder.
    if (frame.format !== 'NV12' && frame.format !== 'I420') return;
    const width = Math.ceil(frame.codedWidth / 64) * 64;
    const height = Math.ceil(frame.codedHeight / 64) * 64;
    const charge = width * height * 2; // includes padding and headroom over 1.5 bytes/pixel
    if (!charge || charge > limit) return;
    while (bytes + charge > limit || hot.size >= 96) forget(hot.keys().next().value!);
    try {
      hot.set(n, { frame: frame.clone(), charge });
      bytes += charge;
    } catch {
      clearHot();
      canClone = false;
      limit = 0;
    }
  }
  const unreadable = new Set<number>();
  const open = new Map<number, { key: string; f?: Footage; retryAt?: number }>();

  function close(s: number) {
    open.get(s)?.f?.close();
    open.delete(s);
  }
  function release() {
    for (const s of open.keys()) close(s);
    clearHot();
  }
  addEventListener('pagehide', release);
  function hide() {
    if (drawn !== -1) bakedPlayed();
    drawn = -1;
    if (canvas) canvas.style.display = 'none';
  }
  function stop() {
    wanted = -1;
    hide();
  }
  function want(s: number) {
    const key = keys[s];
    if (!key || !have.has(key)) return;
    const prev = open.get(s);
    if (prev && (!prev.retryAt || Date.now() < prev.retryAt)) return prev.f;
    const entry: { key: string; f?: Footage; retryAt?: number } = { key };
    open.set(s, entry);
    void Footage.open(`out/baked/${key}.mp4`, fps, { anyDecoder: true })
      .catch(() => null)
      .then((f) => {
        if (open.get(s) !== entry) return f?.close();
        if (!f) {
          entry.retryAt = Date.now() + LOOK_MS;
          forgetSecond(s);
          unreadable.add(s);
          report(s, key, false);
          return;
        }
        entry.f = f;
        f.onError = () => {
          if (open.get(s) !== entry) return;
          f.close();
          entry.f = undefined;
          entry.retryAt = Date.now() + LOOK_MS;
          forgetSecond(s);
          unreadable.add(s);
          report(s, key, false);
          if (Math.floor(wanted / fps) === s) {
            hide();
            repaint();
          }
        };
        const requested = () => Math.floor(wanted / fps) === s && wanted !== drawn;
        f.onFrame = () => {
          if (open.get(s) !== entry || !requested()) return;
          const k = wanted % fps;
          if (f.frame(k)?.n === k) repaint();
        };
        f.frame(requested() ? wanted % fps : 0);
      });
  }
  async function refresh(remind = false) {
    if (!compiled || (!served() && !canAsk())) return;
    looked = Date.now();
    const mine = ++lookup;
    checking = true;
    const ix = (await fetchFile(local('/baked/index.json'), { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)) as Index | null;
    if (mine !== lookup) return;
    checking = false;
    const second = Math.floor(wanted / fps);
    const key = keys[second];
    const had = !!key && have.has(key);
    const next = new Set(ix?.version === 3 ? ix.segments : []);
    for (let s = 0; s < keys.length; s++) {
      const file = keys[s]!;
      if (have.has(file) && !next.has(file)) {
        forgetSecond(s);
        unreadable.add(s);
        report(s, file, false);
      } else if (remind && unreadable.has(s)) report(s, file, false);
    }
    have = next;
    for (const [s, entry] of open) if (!have.has(entry.key)) close(s);
    if (key && had !== have.has(key)) {
      if (had) hide();
      repaint();
    } else if (key && remind && have.has(key) && unreadable.has(second)) {
      // The producer can republish the same key after a failed read. Retry a stationary frame on notification.
      const entry = open.get(second);
      if (entry?.retryAt) close(second);
      if (!open.has(second)) repaint();
    }
  }
  function select() {
    ++lookup;
    checking = false;
    stop();
    release();
    have.clear();
    unreadable.clear();
    keys = [];
    if (!compiled || !opaqueBake(compiled.c, compiled.group)) return;
    const { c, theme, group } = compiled;
    fps = Math.round(c.meta.fps);
    // Reserve at most a quarter of the Stage's pressure-adjusted picture budget for previous scrubs.
    if (canClone) limit = Math.min(32 * 1024 ** 2, frameBudget(c.meta.width, c.meta.height, fps).bytes / 4);
    const key = bakeSegmentKeyer(c, theme, motionLevel(), bakeScale, previewScale(), group);
    keys = Array.from({ length: bakeSeconds(c) }, (_, s) => key(s));
    void refresh();
  }
  return {
    use(c: Compiled, theme: string, live: boolean, group: string) {
      compiled = live ? { c, theme, group } : null;
      select();
    },
    setScale(scale: unknown) {
      const next = bakeScaleOf(scale);
      if (next === bakeScale) return;
      bakeScale = next;
      select();
      if (compiled) repaint();
    },
    setGroup(group: string) {
      if (!compiled || compiled.group === group) return;
      compiled.group = group;
      select();
    },
    refresh: () => refresh(true),
    stop,
    release,
    visible: () => drawn !== -1,
    frame(t: number, playing: boolean, canSkipLive: boolean): boolean {
      if (!compiled || !keys.length) return false;
      if (!checking && Date.now() - looked > LOOK_MS) void refresh();
      const n = Math.round(t * compiled.c.meta.fps);
      wanted = n;
      const s = Math.floor(n / fps);
      if (playing && hot.size) clearHot();
      // A selected layer still needs its live geometry. Reusing a large composite then pays for both draws.
      const reuse = limit && !playing && canSkipLive;
      const cached = reuse && have.has(keys[s]!) && !unreadable.has(s) ? hot.get(n) : undefined;
      // A hit needs no decoder. Keep the one open decoder warm for the next uncovered frame.
      if (!cached || open.size > 1) {
        for (const k of open.keys()) if (k !== s && !(playing && k === s + 1)) close(k);
      }
      const f = cached ? undefined : want(s);
      if (playing) want(s + 1);
      if (drawn === n && n >= 0) return true;
      let frame: VideoFrame;
      if (cached) {
        hot.delete(n);
        hot.set(n, cached);
        frame = cached.frame;
      } else {
        const got = f?.frame(n % fps);
        if (n < 0 || n >= compiled.c.frames || !got || got.n !== n % fps) {
          hide();
          return false;
        }
        frame = got.frame;
        if (reuse) remember(n, frame);
      }
      if (!canvas) {
        canvas = document.createElement('canvas');
        canvas.className = 'baked';
        canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;z-index:2147483646;pointer-events:none';
      }
      if (canvas.parentNode !== stage) stage.appendChild(canvas);
      const { displayWidth: w, displayHeight: h } = frame;
      if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
      canvas.getContext('2d')!.drawImage(frame, 0, 0);
      canvas.style.display = '';
      if (drawn === -1) bakedPlaying();
      drawn = n;
      if (unreadable.delete(s)) report(s, keys[s]!, true);
      return true;
    },
  };
}
