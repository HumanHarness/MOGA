// macOS frame-preview experiment. A read only fills RAM. The current playhead alone may paint it.
import { mergeFramePart, type PreviewFrames } from '../core/preview-frames.ts';
import { fetchFile } from './footage.ts';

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
  // About 64 frames at 1080p, 256 at half size. Eviction stops at 90% so a scrub does not evict on every read.
  // The frames around the playhead stay, as in FilmCraft's monitor cache, so stepping back never reads the disk.
  const budget = 512 * 2 ** 20;
  const near = 3;
  const frameOf = new Map<string, number>();
  let playhead = -1;
  let requested = -1;
  let used = 0,
    generation = 0;
  let wanted: string | null = null;
  let onlyRam = new Set<string>();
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
    if (!file || ram.has(file) || pending.has(file) || pending.size >= 2) return;
    const mine = generation;
    const size = part.width * part.height * 4;
    pending.add(file);
    void (async () => {
      const r = await fetchFile(local('/baked/rgba/' + file + '?bytes=' + size));
      if (!r.ok) throw new Error('Missing frame');
      const bytes = await r.arrayBuffer();
      if (bytes.byteLength !== size) throw new Error('Incomplete frame');
      if (mine !== generation) return;
      const pixels = new ImageData(new Uint8ClampedArray(bytes), part.width, part.height);
      if (used + size > budget) {
        let dropped = false;
        for (const [id, px] of ram) {
          if (used + size <= budget * 0.9) break;
          if (Math.abs((frameOf.get(id) ?? -Infinity) - playhead) <= near) continue;
          used -= px.data.byteLength;
          ram.delete(id);
          frameOf.delete(id);
          if (onlyRam.delete(id)) dropped = true;
        }
        if (dropped) residency([...onlyRam]);
      }
      ram.set(file, pixels);
      frameOf.set(file, part.second * part.fps + i);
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
    },
    frame(n: number, fps: number, play: boolean) {
      const s = Math.floor(n / fps),
        i = n % fps;
      const part = parts.get(s);
      const id = part?.missing?.[i];
      playhead = n;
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
        const ahead = parts.get(Math.floor((n + 1) / fps));
        if (ahead) read(ahead, (n + 1) % fps);
      }
      return px;
    },
  };
}
