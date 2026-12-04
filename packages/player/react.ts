// React glue for @moga/player: <Motion motion={TitleCard} time={t} /> draws a component in a React tree. Given a time
// (or a frame) it draws that moment, as a renderer wants; given neither it plays on the page's clock.
//
//   import TitleCard from '@/components/moga/title-card';
//   import preset from '@/components/moga/theme.js';
//   <Motion motion={TitleCard} preset={preset} duration={5} props={{ title: 'Hello' }} fit />
import { createElement, useEffect, useRef, useState, type CSSProperties } from 'react';
import type { MountOptions, Player, Schema } from './player.ts';

export type MotionDef = { tag: string; schema: Schema; mount(host: HTMLElement, o?: MountOptions): Player };
export type MotionProps = MountOptions & {
  motion: MotionDef;
  /** Draws this time (seconds). */
  time?: number;
  /** Draws this frame at fps (Remotion's useCurrentFrame()). */
  frame?: number;
  /** Without time or frame: plays (default) or holds. */
  playing?: boolean;
  /** Called with the player once it is mounted, and with null when it goes. */
  onPlayer?: (p: Player | null) => void;
  className?: string;
  style?: CSSProperties;
};

export function Motion({ motion, time, frame, playing = true, onPlayer, className, style, ...o }: MotionProps) {
  // the box, as React hands it over; the player, read and written in effects only
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const player = useRef<Player | null>(null);
  // mount once per component and box; everything else is a set() on the mounted one
  useEffect(() => {
    if (!host) return;
    const p = motion.mount(host, o);
    player.current = p;
    onPlayer?.(p);
    return () => {
      p.destroy();
      player.current = null;
      onPlayer?.(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [host, motion, o.width, o.height, o.fps, o.seed, o.loop]);
  const props = JSON.stringify(o.props ?? {});
  useEffect(() => {
    player.current?.set({ props: o.props, theme: o.theme, preset: o.preset, duration: o.duration, fit: o.fit });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [host, motion, props, o.theme, o.preset, o.duration, o.fit]);
  useEffect(() => {
    const p = player.current;
    if (!p) return;
    if (frame !== undefined) p.frame(frame);
    else if (time !== undefined) p.seek(time);
    else if (playing) p.play();
    else p.pause();
    return () => p.pause();
  }, [host, motion, time, frame, playing, props, o.theme, o.preset, o.duration]);
  return createElement('div', { ref: setHost, className, style: { position: 'relative', overflow: 'hidden', ...style } });
}
