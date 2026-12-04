// Remotion glue for @moga/player: <MotionClip motion={TitleCard} /> draws a component at Remotion's current frame,
// sized to the composition, and holds the render until what the frame shows (its fonts, its pictures) has loaded.
//
//   <Composition id="title" component={() => <MotionClip motion={TitleCard} preset={preset} />}
//     width={1920} height={1080} fps={30} durationInFrames={150} />
import { createElement, useEffect, useState } from 'react';
import { continueRender, delayRender, useCurrentFrame, useVideoConfig } from 'remotion';
import { Motion, type MotionProps } from './react.ts';
import type { Player } from './player.ts';

export type MotionClipProps = Omit<MotionProps, 'time' | 'frame' | 'playing' | 'width' | 'height' | 'fps'>;

export function MotionClip({ duration, onPlayer, style, ...o }: MotionClipProps) {
  const frame = useCurrentFrame();
  const { fps, width, height, durationInFrames } = useVideoConfig();
  const [player, setPlayer] = useState<Player | null>(null);
  // held from the first render until the player has mounted and drawn
  const [mounting] = useState(() => ({ h: delayRender(`MOGA ${o.motion.tag}`), held: true }));
  // Motion draws the frame in its own effect, which runs before this one
  useEffect(() => {
    if (!player) return;
    const h = delayRender(`MOGA ${o.motion.tag} frame ${frame}`);
    let done = false;
    void player.ready().then(() => {
      done = true;
      continueRender(h);
      if (mounting.held) continueRender(mounting.h);
      mounting.held = false;
    });
    return () => {
      if (!done) continueRender(h);
    };
  }, [player, frame, mounting, o.motion.tag]);
  return createElement(Motion, {
    ...o,
    frame,
    fps,
    width,
    height,
    duration: duration ?? durationInFrames / fps,
    onPlayer: (p: Player | null) => {
      setPlayer(p);
      onPlayer?.(p);
    },
    style: { position: 'absolute', inset: 0, ...style },
  });
}
