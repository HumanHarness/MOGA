// Compare stages paint individual frames. Only one of them may also follow the playhead with its own mix.
type Stage = (m: object) => void;

/** A stage answers only the current request. This includes the browser case where it hands its mix back
 * to the Studio, which received the play button's tap. */
export function gridSoundRoute(hand: boolean, stopHanded: () => void) {
  let current: { post: Stage; origin: number; t: number; request: number } | undefined;
  let request = 0;
  function release(post: Stage) {
    if (current?.post !== post) return;
    current = undefined;
    post({ type: 'compare-sound' });
    if (hand) stopHanded();
  }
  return {
    release,
    accepts: (post: Stage, id: number | undefined) => current?.post === post && current.request === id,
    sync(post: Stage, selected: boolean, t: number, duration: number, now = Date.now()) {
      if (!selected || !(t >= 0 && t < duration && Number.isFinite(duration))) return release(post);
      const origin = now - t * 1000;
      // The comparison clock ticks at 30 fps. Continue the same mix through ordinary ticks, even late ones.
      if (current?.post === post && t >= current.t && Math.abs(origin - current.origin) < 1000 / 30) {
        current.t = t;
        return;
      }
      if (current) release(current.post);
      current = { post, origin, t, request: ++request };
      post({ type: 'compare-sound', t, at: now, request, hand });
    },
  };
}
