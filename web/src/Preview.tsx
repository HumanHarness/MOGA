import * as stylex from '@stylexjs/stylex';
import { radiusVars } from '@astryxdesign/core/theme/tokens.stylex';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { AspectRatio } from '@astryxdesign/core/AspectRatio';
import { VStack } from '@astryxdesign/core/VStack';
import { context } from './moga.ts';
import { STAGE_URL, stagePayload, type Theme } from './stage.ts';

// The live stage: the same page the exporter pictures frame by frame, driven over its host channel (runtime/host.ts)
// with the document sent inline. What plays here is what the export encodes.
type StageWindow = Window & { renderFrame(t: number): void; MOGA: { setTheme(m: string): void } };

const styles = stylex.create({
  frame: { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', borderWidth: 0, pointerEvents: 'none' },
  clip: { overflow: 'hidden', borderRadius: radiusVars['--radius-container'] },
});

export function Preview(props: {
  composition: string;
  mode: Theme;
  t: number;
  onT: (t: number) => void;
  playing: boolean;
  onPlaying: (p: boolean) => void;
  onDuration: (d: number) => void;
  version: number;
}) {
  const { composition, mode, t, playing, version } = props;
  const frame = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  const [duration, setDuration] = useState(1);
  const stage = () => (frame.current?.contentWindow as StageWindow | null) ?? null;
  const reported = useEffectEvent((d: number) => {
    setDuration(d);
    props.onDuration(d);
  });
  const tick = useEffectEvent((next: number) => props.onT(next));
  const ended = useEffectEvent(() => props.onPlaying(false));
  const now = useEffectEvent(() => ({ t, mode }));

  // (re)load the document: on open, and whenever the project changed (the agent edited it)
  useEffect(() => {
    const f = frame.current;
    if (!f) return;
    let live = true;
    const load = () => {
      const w = f.contentWindow;
      if (!w || !live) return;
      const on = (e: MessageEvent) => {
        if (e.source !== w || typeof e.data !== 'string') return;
        const m = JSON.parse(e.data);
        if (m.type !== 'loaded') return;
        removeEventListener('message', on);
        if (!live) return;
        reported(m.duration);
        setReady(true);
        (w as StageWindow).renderFrame(Math.min(now().t, m.duration));
      };
      addEventListener('message', on);
      try {
        const payload = stagePayload(context().project, { composition }, now().mode);
        w.postMessage(JSON.stringify({ type: 'load', composition, ...payload }), '*');
      } catch {
        removeEventListener('message', on);
      }
    };
    if (f.contentDocument?.readyState === 'complete' && f.contentWindow?.location.href !== 'about:blank') load();
    else f.addEventListener('load', load, { once: true });
    return () => {
      live = false;
      f.removeEventListener('load', load);
    };
  }, [composition, version]);

  useEffect(() => {
    if (ready) stage()?.MOGA.setTheme(mode);
  }, [mode, ready]);

  useEffect(() => {
    if (ready) stage()?.renderFrame(t);
  }, [t, ready]);

  useEffect(() => {
    if (!playing || !ready) return;
    let raf = 0;
    const start = performance.now();
    const from = now().t >= duration - 0.05 ? 0 : now().t;
    const step = (at: number) => {
      const next = from + (at - start) / 1000;
      if (next >= duration) {
        tick(Math.max(0, duration - 1 / 30));
        ended();
        return;
      }
      tick(next);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, ready, duration]);

  return (
    <VStack xstyle={styles.clip}>
      <AspectRatio ratio={16 / 9}>
        <iframe ref={frame} src={STAGE_URL} title="预览" data-testid="stage" {...stylex.props(styles.frame)} />
      </AspectRatio>
    </VStack>
  );
}
