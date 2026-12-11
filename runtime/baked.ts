// The published seconds of the current preview variant. The latest requested frame owns the canvas.
// A missing file, pending decoder or late frame leaves the stage free to paint that time live.
// Each second's key comes from the host (bake_status, worked out in Node): the page never works one out itself, as
// JavaScriptCore and V8 can round an eased value differently and name another file than the one baked.
import type { PreviewFrames } from '../core/preview-frames.ts';
import { previewFrameStore } from './preview-frames.ts';
import { bakeSeconds, bakeVariant, opaqueBake } from '../core/bake-key.ts';
import type { Compiled } from '../core/types.ts';
import { Footage, fetchFile, served } from './footage.ts';
import { canAsk } from './app-fetch.ts';
import { motionLevel } from './depth.ts';
import { bakeScaleOf } from '../core/bake-scale.ts';
import { bakedPlayed, bakedPlaying } from './frame-budget.ts';

type Index = { version: 3; segments: string[] };
/** The keys the host handed: by second, for one preview variant (bakeVariant). */
export type HandedKeys = { variant: string; seconds: Record<number, string> };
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
  let handed: HandedKeys | null = null;
  let have = new Set<string>();
  let looked = 0;
  let lookup = 0;
  let checking = false;
  let wanted = -1;
  let drawn = -1;
  let canvas: HTMLCanvasElement | null = null;
  const unreadable = new Set<number>();
  const open = new Map<number, { key: string; f?: Footage; retryAt?: number }>();

  let frameMode = false;
  const images = previewFrameStore(
    local,
    repaint,
    (ids) => stage.dispatchEvent(new CustomEvent('moga:ram-only', { detail: { ids } })),
    (part, n) => stage.dispatchEvent(new CustomEvent('moga:frame-need', { detail: { n, segment: part.segment } })),
    (part, i, file) => stage.dispatchEvent(new CustomEvent('moga:frame-missing', { detail: { second: part.second, segment: part.segment, i, file } })),
  );
  function surface(w: number, h: number) {
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.className = 'baked';
      canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;z-index:2147483646;pointer-events:none';
    }
    if (canvas.parentNode !== stage) stage.appendChild(canvas);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    canvas.style.display = '';
    return canvas.getContext('2d')!;
  }
  function close(s: number) {
    open.get(s)?.f?.close();
    open.delete(s);
  }
  function release() {
    for (const s of open.keys()) close(s);
  }
  function hide() {
    if (drawn !== -1) bakedPlayed();
    drawn = -1;
    if (canvas) canvas.style.display = 'none';
  }
  function stop() {
    images.stop();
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
    if (frameMode || !compiled || (!served() && !canAsk())) return;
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
    images.reset();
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
    const mine = handed?.variant === bakeVariant(theme, motionLevel(), bakeScale, previewScale(), group) ? handed.seconds : {};
    keys = Array.from({ length: bakeSeconds(c) }, (_, s) => mine[s] ?? '');
    void refresh();
  }
  return {
    use(c: Compiled, theme: string, live: boolean, group: string) {
      compiled = live ? { c, theme, group } : null;
      select();
    },
    frameParts(list: PreviewFrames[] | null, replace = true) {
      if (!frameMode && list === null) return;
      const previous = frameMode ? images.file(drawn, fps) : null;
      frameMode = list !== null;
      if (list) images.update(list, keys, replace);
      else images.clear();
      if (previous && images.file(drawn, fps) === previous) return;
      stop();
      repaint();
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
    /** Reads the index again; with keys, takes them (null: none) and selects the seconds again. */
    refresh(next?: HandedKeys | null) {
      if (next === undefined) return void refresh(true);
      if (JSON.stringify(next) === JSON.stringify(handed)) return;
      handed = next;
      select();
      if (compiled) repaint();
    },
    stop,
    release,
    visible: () => drawn !== -1,
    frame(t: number, playing: boolean): boolean {
      if (!compiled || !keys.length) return false;
      if (frameMode) {
        const n = Math.round(t * compiled.c.meta.fps);
        const px = images.frame(n, fps, playing);
        if (!px) {
          hide();
          return false;
        }
        if (drawn !== n) surface(px.width, px.height).putImageData(px, 0, 0);
        drawn = n;
        return true;
      }
      if (!checking && Date.now() - looked > LOOK_MS) void refresh();
      const n = Math.round(t * compiled.c.meta.fps);
      wanted = n;
      const s = Math.floor(n / fps);
      for (const k of open.keys()) if (k !== s && !(playing && k === s + 1)) close(k);
      const f = want(s);
      if (playing) want(s + 1);
      if (drawn === n && n >= 0) return true;
      const got = f?.frame(n % fps);
      if (n < 0 || n >= compiled.c.frames || !got || got.n !== n % fps) {
        hide();
        return false;
      }
      surface(got.frame.displayWidth, got.frame.displayHeight).drawImage(got.frame, 0, 0);
      if (drawn === -1) bakedPlaying();
      drawn = n;
      if (unreadable.delete(s)) report(s, keys[s]!, true);
      return true;
    },
  };
}
