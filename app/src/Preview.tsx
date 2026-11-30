import * as stylex from '@stylexjs/stylex';
import { radiusVars } from '@astryxdesign/core/theme/tokens.stylex';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { AspectRatio } from '@astryxdesign/core/AspectRatio';
import { VStack } from '@astryxdesign/core/VStack';
import type { Target } from './api';

// The stage is the real renderer (runtime/stage.html), so what you see here is exactly what renders headless.
type StageWindow = Window & {
  ready: Promise<void>;
  TOTAL: number;
  renderFrame: (t: number) => void;
  MOGA: { load: (doc: unknown, tokens: unknown) => Promise<void>; setTheme: (m: string) => void };
};

const styles = stylex.create({
  frame: { position: 'absolute', top: 0, left: 0, borderWidth: 0, transformOrigin: '0 0', pointerEvents: 'none' },
  size: (k: number) => ({ width: 1920, height: 1080, transform: `scale(${k})` }),
  clip: { overflow: 'hidden', borderRadius: radiusVars['--radius-container'] },
});

export function Preview(props: {
  target: Target;
  mode: 'light' | 'dark';
  /** Screen language; '' is the source language. */
  lang: string;
  t: number;
  onT: (t: number) => void;
  playing: boolean;
  onPlaying: (p: boolean) => void;
  onDuration: (d: number) => void;
  loop?: boolean;
  version: number;
}) {
  const { target, mode, lang, t, playing, loop, version } = props;
  const box = useRef<HTMLElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [k, setK] = useState(0.4);
  const [readySrc, setReadySrc] = useState('');
  const query = `${target.kind}=${encodeURIComponent(target.name)}${lang ? `&lang=${encodeURIComponent(lang)}` : ''}`;
  const src = `/runtime/stage.html?${query}`;
  const ready = readySrc === src;
  const stage = () => (frame.current?.contentWindow as StageWindow | null) ?? null;

  const reported = useEffectEvent((d: number) => props.onDuration(d));
  const tick = useEffectEvent((next: number) => props.onT(next));
  const stop = useEffectEvent(() => props.onPlaying(false));
  const current = useEffectEvent(() => ({ t, mode }));

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setK(el.clientWidth / 1920));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // a new target mounts a new iframe: wait for its stage, report the duration
  useEffect(() => {
    const f = frame.current;
    if (!f) return;
    const onLoad = async () => {
      const w = f.contentWindow as StageWindow | null;
      if (!w) return;
      await w.ready;
      reported(w.TOTAL);
      setReadySrc(src);
    };
    f.addEventListener('load', onLoad);
    return () => f.removeEventListener('load', onLoad);
  }, [src]);

  // the project changed on disk (an agent edited it): reload the doc in place, keep the playhead
  useEffect(() => {
    if (!ready || version === 0) return;
    let live = true;
    fetch(`/api/stage?${query}`)
      .then((r) => r.json())
      .then(async ({ doc, tokens }) => {
        const w = frame.current?.contentWindow as StageWindow | null;
        if (!live || !w) return;
        const now = current();
        await w.MOGA.load({ ...doc, meta: { ...doc.meta, theme: now.mode } }, tokens);
        reported(w.TOTAL);
        w.renderFrame(now.t);
      });
    return () => {
      live = false;
    };
  }, [version, ready, query]);

  useEffect(() => {
    if (ready) stage()?.MOGA.setTheme(mode);
  }, [mode, ready]);

  useEffect(() => {
    if (ready) stage()?.renderFrame(t);
  }, [t, ready]);

  useEffect(() => {
    const w = frame.current?.contentWindow as StageWindow | null;
    if (!playing || !ready || !w) return;
    let raf = 0;
    const start = performance.now();
    const from = current().t >= w.TOTAL - 0.05 ? 0 : current().t;
    const step = (now: number) => {
      let next = from + (now - start) / 1000;
      if (next >= w.TOTAL) {
        if (!loop) {
          tick(w.TOTAL - 1 / 30);
          stop();
          return;
        }
        next %= w.TOTAL;
      }
      tick(next);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, ready, loop]);

  return (
    <VStack ref={box} xstyle={styles.clip}>
      <AspectRatio ratio={16 / 9}>
        <iframe
          ref={frame}
          key={src}
          src={src}
          title="预览"
          sandbox="allow-scripts allow-same-origin"
          data-testid="stage"
          {...stylex.props(styles.frame, styles.size(k))}
        />
      </AspectRatio>
    </VStack>
  );
}
