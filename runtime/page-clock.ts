// When the preview's play looks at the time again: at the next display frame. A preview in a frame hears two: its own
// `requestAnimationFrame`, and the display frames of the page around it, which it asks for one at a time (`clock`,
// answered with `tick` by studio/features/stage-asks.ts). Safari calls a frame of another origin back only 30 times a
// second, its timers too, however fast the display is and however little is drawn, and a film of 30 frames a second
// then passes frames over (#2973); the page around it is called at every display frame. Whichever comes first goes on,
// so a page that never answers leaves the frame its own callbacks. Checked in formal/page-clock.

let ask: (() => void) | null = null;
/** An ask is out: another is sent only once it is answered, however often the page's own callback came first. */
let asked = false;
let waiting: (() => void)[] = [];

/** Where this page asks for the next display frame of the page around it. */
export function clockFrom(to: () => void) {
  ask = to;
}

/** The page around this one drew a display frame. */
export function ticked() {
  asked = false;
  const due = waiting;
  waiting = [];
  for (const go of due) go();
}

/** Runs `f` once, at the next display frame this page hears of. */
export function nextFrame(f: () => void) {
  let over = false;
  const go = () => {
    if (over) return;
    over = true;
    waiting = waiting.filter((w) => w !== go);
    f();
  };
  waiting.push(go);
  // a worker with no display of its own (Node, in the tests) goes by the time
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(go);
  else setTimeout(go, 1000 / 60);
  if (!ask || asked) return;
  asked = true;
  ask();
}
