type Playback = { shown: Record<string, number>; lag: number[]; wall: number };

export function playbackMetrics(key: string, tracks: number, { shown, lag, wall }: Playback) {
  if (!Number.isFinite(wall) || wall <= 0) throw new Error(`${key}: invalid duration`);
  const ids = Array.from({ length: tracks }, (_, k) => `t${k}`);
  const missing = ids.filter((id) => !Number.isSafeInteger(shown[id]) || shown[id] <= 0);
  if (missing.length) throw new Error(`${key}: no frames shown on ${missing.join(', ')}, refusing baseline`);
  const per = ids.map((id) => shown[id] / wall);
  if (!lag.length || !lag.every(Number.isFinite)) throw new Error(`${key}: missing or invalid lag samples`);
  const sorted = lag.map(Math.abs).sort((a, b) => a - b);
  return {
    mean: +(per.reduce((a, b) => a + b, 0) / tracks).toFixed(1),
    worst: +Math.min(...per).toFixed(1),
    lagFrames: sorted[Math.floor(0.95 * (sorted.length - 1))],
  };
}

/** Runs inside the stage page. One fresh page per track count. */
export async function observePlayback({ secs, fps }: { secs: number; fps: number }): Promise<Playback> {
  const w = window as any;
  const shown: Record<string, number> = {};
  const lag: number[] = [];
  let t0 = 0;
  const clock = () => (performance.now() - t0) / 1000;
  const visible = (el: Element) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const seen = (layer: string, frame: number) => {
    if (!t0) return;
    shown[layer] = (shown[layer] || 0) + 1;
    lag.push(Math.floor(clock() * fps + 1e-6) - frame);
  };
  // previewClips decodes stills off the document. Their load event is over before
  // replaceChild shows them. Count only decoded, visible replacements in the layer.
  const stills = new MutationObserver((records) => {
    for (const record of records)
      for (const img of record.addedNodes) {
        if (!(img instanceof HTMLImageElement) || !img.naturalWidth || !visible(img)) continue;
        const m = /[?&]n=(\d+)/.exec(img.src);
        const layer = img.closest<HTMLElement>('[data-layer]')?.dataset.layer;
        if (layer && m) seen(layer, +m[1]);
      }
  });
  stills.observe(document.body, { childList: true, subtree: true });
  const watch = () =>
    document.querySelectorAll<HTMLVideoElement>('[data-layer] video').forEach((v) => {
      if ((v as any).__seen) return;
      (v as any).__seen = true;
      const cb = (_: number, md: { mediaTime: number }) => {
        const layer = v.closest<HTMLElement>('[data-layer]')?.dataset.layer;
        if (layer && visible(v)) seen(layer, Math.round(md.mediaTime * fps));
        v.requestVideoFrameCallback(cb);
      };
      v.requestVideoFrameCallback(cb);
    });
  watch();
  const timer = setInterval(watch, 100);
  // a frame decoded in the page reaching a layer's picture, with the frame the stage wanted then (a late layer
  // keeps an earlier frame: that counts as lag, not as a frame shown)
  document.addEventListener('moga:frame', (e) => {
    const d = (e as CustomEvent).detail as { n: number; target: number; painted: boolean };
    if (!t0) return;
    const el = e.target as HTMLElement;
    const layer = el.dataset.layer;
    if (!layer || !visible(el)) return;
    if (d.painted) shown[layer] = (shown[layer] || 0) + 1;
    lag.push(d.target - d.n);
  });
  // the stage plays on its own clock where it can; otherwise it is painted every display frame, as the Studio did
  let raf = 0;
  if (w.MOGA.play) await w.MOGA.play(0);
  t0 = performance.now();
  if (!w.MOGA.play) {
    const step = () => {
      w.renderFrame(clock());
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  }
  await new Promise((r) => setTimeout(r, secs * 1000));
  const wall = clock();
  if (w.MOGA.pause) w.MOGA.pause();
  cancelAnimationFrame(raf);
  clearInterval(timer);
  stills.disconnect();
  t0 = 0;
  return { shown, lag, wall };
}
