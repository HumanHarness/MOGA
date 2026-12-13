// macOS frame-preview experiment. A read only fills RAM. The current playhead alone may paint it.
import { mergeFramePart, type PreviewFrames } from '../core/preview-frames.ts';
import { fetchFile } from './footage.ts';
import { afterKills } from './frame-budget.ts';

/** The ring always holds this many whole frames, whatever the budget: a 4K frame is 33 MB. */
const FLOOR_FRAMES = 8;
/** Reads at once: the stage server decodes them on several threads (ops/frame-decode.ts). */
const READS = 6;

export function previewFrameStore(
  local: (url: string) => string,
  repaint: () => void,
  residency: (keys: string[]) => void,
  need: (part: PreviewFrames, n: number) => void,
  failed: (part: PreviewFrames, i: number, file: string) => void,
) {
  const ram = new Map<string, ImageData>();
  const pending = new Set<string>();
  const parts = new Map<number, PreviewFrames>();
  // About 64 frames at 1080p, 256 at half size: a ring around the playhead that moves with it. Playing reads the
  // frames ahead from disk before the playhead reaches them; past the budget the frames farthest from it go (behind
  // counts twice, as the preview plays forward), down to 90% so a scrub does not evict on every read. The frames next to
  // the playhead always stay, as in FilmCraft's monitor cache, so stepping back never reads the disk. The budget is MOGA's
  // (ops/memory.ts stageFrameBytes, asked of the stage's server; 512 MiB until it answers or where none does), halved
  // after the page was ended while playing, and never less than a few whole frames.
  let budget = afterKills(512 * 2 ** 20);
  void fetchFile(local('/memory'))
    .then((r) => (r.ok ? r.json() : null))
    .then((m: { frames?: number } | null) => m?.frames && (budget = afterKills(m.frames)))
    .catch(() => {});
  const cap = (frame: number) => Math.max(budget, FLOOR_FRAMES * frame);
  const near = 3;
  const distance = (n: number) => (n >= playhead ? n - playhead : 2 * (playhead - n));
  const frameOf = new Map<string, number>();
  let playhead = -1;
  let requested = -1;
  let used = 0,
    generation = 0;
  let wanted: string | null = null;
  let onlyRam = new Set<string>();
  // How long one read takes, on average. Playing starts only reads that can arrive before their frame is due, as in
  // FilmCraft's scheduler: one that cannot would only delay the reads behind it.
  let readMs = 0;
  let playing = false;
  function updateResidency() {
    const keys = new Set<string>();
    for (const p of parts.values()) for (const [i, id] of Object.entries(p.missing ?? {})) if (!p.files[+i] && ram.has(id)) keys.add(id);
    if (keys.size !== onlyRam.size || [...keys].some((id) => !onlyRam.has(id))) {
      onlyRam = keys;
      residency([...keys]);
    }
  }
  function reset() {
    requested = -1;
    generation++;
    wanted = null;
    parts.clear();
    updateResidency();
  }
  function read(part: PreviewFrames, i: number) {
    const file = part.files[i];
    if (!file || ram.has(file) || pending.has(file) || pending.size >= READS) return;
    const mine = generation;
    const size = part.width * part.height * 4;
    const n = part.second * part.fps + i;
    const began = performance.now();
    pending.add(file);
    void (async () => {
      const r = await fetchFile(local('/baked/rgba/' + file + '?bytes=' + size));
      if (!r.ok) throw new Error('Missing frame');
      const bytes = await r.arrayBuffer();
      if (bytes.byteLength !== size) throw new Error('Incomplete frame');
      const took = performance.now() - began;
      readMs = readMs ? readMs * 0.8 + took * 0.2 : took;
      if (mine !== generation) return;
      // Too late: playing has passed it. It would push out a frame still ahead.
      if (playing && n < playhead && used + size > cap(size)) return;
      const pixels = new ImageData(new Uint8ClampedArray(bytes), part.width, part.height);
      if (used + size > cap(size)) {
        let dropped = false;
        const far = [...ram].sort(([a], [b]) => distance(frameOf.get(b) ?? -Infinity) - distance(frameOf.get(a) ?? -Infinity));
        for (const [id, px] of far) {
          if (used + size <= cap(size) * 0.9) break;
          if (Math.abs((frameOf.get(id) ?? -Infinity) - playhead) <= near) continue;
          used -= px.data.byteLength;
          ram.delete(id);
          frameOf.delete(id);
          if (onlyRam.delete(id)) dropped = true;
        }
        if (dropped) residency([...onlyRam]);
      }
      ram.set(file, pixels);
      frameOf.set(file, n);
      used += size;
    })()
      .catch(() => {
        if (mine === generation && parts.get(part.second)?.files[i] === file) {
          parts.get(part.second)!.files[i] = null;
          failed(part, i, file);
        }
      })
      .finally(() => {
        pending.delete(file);
        if (wanted && (!ram.has(wanted) || wanted === file)) repaint();
      });
  }
  return {
    reset,
    clear() {
      reset();
      ram.clear();
      frameOf.clear();
      used = 0;
    },
    update(list: PreviewFrames[], keys: string[], replace: boolean) {
      if (replace) parts.clear();
      for (const part of list)
        if (keys[part.second] === part.segment) {
          parts.set(part.second, mergeFramePart({ ...part, files: [...part.files] }, parts.get(part.second)));
        }
      updateResidency();
    },
    file(n: number, fps: number) {
      const p = parts.get(Math.floor(n / fps));
      const id = p?.missing?.[n % fps];
      return p?.files[n % fps] ?? (id && ram.has(id) ? id : null);
    },
    stop() {
      wanted = null;
      playing = false;
    },
    frame(n: number, fps: number, play: boolean) {
      const s = Math.floor(n / fps),
        i = n % fps;
      const part = parts.get(s);
      const id = part?.missing?.[i];
      playhead = n;
      playing = play;
      wanted = part?.files[i] ?? (id && ram.has(id) ? id : null);
      if (!part) return;
      if (!wanted) {
        if (requested !== n && n >= 0 && i < part.files.length) {
          requested = n;
          need(part, n);
        }
        return;
      }
      requested = -1;
      const px = ram.get(wanted);
      if (px) {
        ram.delete(wanted);
        ram.set(wanted, px);
      } else read(part, i);
      if (play) {
        // Two thirds of the ring lies ahead: the next frames on disk not yet in RAM that a read still reaches in time.
        const reach = Math.floor((cap(part.width * part.height * 4) * 0.6) / (part.width * part.height * 4));
        const late = Math.ceil((readMs * fps) / 1000);
        for (let m = n + Math.max(1, Math.min(late, reach)), asked = 0; m <= n + reach && asked < READS && pending.size < READS; m++) {
          const ahead = parts.get(Math.floor(m / fps));
          const file = ahead?.files[m % fps];
          if (!ahead || !file) continue;
          if (ram.has(file)) continue;
          if (!pending.has(file)) asked++;
          read(ahead, m % fps);
        }
      }
      return px;
    },
  };
}
