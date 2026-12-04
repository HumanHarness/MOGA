// @moga/player/react 0.1.0: plays a MOGA component outside MOGA (https://trymoga.app). MIT License, (c) 2026 HumanHarness.
// Built from packages/player/player.ts in github.com/humanharness/moga; the spec it follows is docs/motion-spec.md there.

// packages/player/react.ts
import { createElement, useEffect, useRef, useState } from "react";
function Motion({ motion, time, frame, playing = true, onPlayer, className, style, ...o }) {
  const [host, setHost] = useState(null);
  const player = useRef(null);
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
  }, [host, motion, o.width, o.height, o.fps, o.seed, o.loop]);
  const props = JSON.stringify(o.props ?? {});
  useEffect(() => {
    player.current?.set({ props: o.props, theme: o.theme, preset: o.preset, duration: o.duration, fit: o.fit });
  }, [host, motion, props, o.theme, o.preset, o.duration, o.fit]);
  useEffect(() => {
    const p = player.current;
    if (!p) return;
    if (frame !== void 0) p.frame(frame);
    else if (time !== void 0) p.seek(time);
    else if (playing) p.play();
    else p.pause();
    return () => p.pause();
  }, [host, motion, time, frame, playing, props, o.theme, o.preset, o.duration]);
  return createElement("div", { ref: setHost, className, style: { position: "relative", overflow: "hidden", ...style } });
}
export {
  Motion
};
