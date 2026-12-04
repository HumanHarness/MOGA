// @moga/player/hyperframes 0.2.0: plays a MOGA component outside MOGA (https://trymoga.app). MIT License, (c) 2026 HumanHarness.
// Built from packages/player/player.ts in github.com/humanharness/moga; the spec it follows is docs/motion-spec.md there.

// packages/player/hyperframes.ts
function follow(player, o = {}) {
  const start = o.start ?? 0;
  const at = (t) => player.seek(Math.max(0, t - start));
  const onSeek = (e) => {
    const { time, waitUntil } = e.detail;
    at(time);
    waitUntil?.(player.ready());
  };
  addEventListener("hf-seek", onSeek);
  const w = globalThis;
  at(w.__hfTypegpuTime ?? w.__hfThreeTime ?? 0);
  return () => removeEventListener("hf-seek", onSeek);
}
export {
  follow
};
