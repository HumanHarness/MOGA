// @moga/player/remotion 0.1.0: plays a MOGA component outside MOGA (https://trymoga.app). MIT License, (c) 2026 HumanHarness.
// Built from packages/player/player.ts in github.com/humanharness/moga; the spec it follows is docs/motion-spec.md there.

// packages/player/remotion.ts
import { createElement, useEffect, useState } from "react";
import { continueRender, delayRender, useCurrentFrame, useVideoConfig } from "remotion";
import { Motion } from "./react.js";
function MotionClip({ duration, onPlayer, style, ...o }) {
  const frame = useCurrentFrame();
  const { fps, width, height, durationInFrames } = useVideoConfig();
  const [player, setPlayer] = useState(null);
  const [mounting] = useState(() => ({ h: delayRender(`MOGA ${o.motion.tag}`), held: true }));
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
    onPlayer: (p) => {
      setPlayer(p);
      onPlayer?.(p);
    },
    style: { position: "absolute", inset: 0, ...style }
  });
}
export {
  MotionClip
};
