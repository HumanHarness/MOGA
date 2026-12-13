// A film made to drop frames, step by step: test and load material for "live or baked" (README section G).
// The promo drops frames on the iPad but almost never on a Mac, so the rule that finds heavy seconds could not be tried
// there. This film raises one kind of cost at a time, in 2-second steps, from nothing to far more than a frame allows,
// so every device has a step where it starts to drop frames, and the seconds on each side of it are known.
//
// 1920 × 1080, 60 fps, 36 s, three ladders of six steps:
//   0–12 s   motion  small shapes crossing the frame fast, each with its own motion blur (an SVG filter of up to 24
//                    offset copies per layer: runtime/depth.ts streakFilter), 0 / 25 / 50 / 100 / 200 / 400 of them
//   12–24 s  blur    full-frame translucent layers with a large blur that changes every frame (a CSS filter redrawn
//                    each frame), 0 / 1 / 2 / 4 / 8 / 16 of them
//   24–36 s  depth   cards spread in depth under a camera whose aperture opens and whose focus sweeps through them (the
//                    promo's push-in, where the iPad took 0.1–3.9 s a frame), 4 / 8 / 16 / 32 / 64 / 128 of them
// Every step has a caption naming it ("motion 100"), so a frame shows where it is. Nothing in it is random: the same
// film everywhere. heavyLadder() gives the composition; projects.mjs builds it as the scenario "heavy-ladder".
export const STEP = 2;
export const LADDERS = [
  { name: 'motion', from: 0, counts: [0, 25, 50, 100, 200, 400] },
  { name: 'blur', from: 12, counts: [0, 1, 2, 4, 8, 16] },
  { name: 'depth', from: 24, counts: [4, 8, 16, 32, 64, 128] },
];
/** Each second of the film: its ladder, step and count. */
export const ladderSecond = (s) => {
  const l = LADDERS.findLast((x) => s >= x.from);
  const step = Math.floor((s - l.from) / STEP);
  return { ladder: l.name, step, count: l.counts[step] };
};

const W = 1920,
  H = 1080,
  FPS = 60;
const hue = (i, n) => `hsl(${Math.round((360 * i) / Math.max(1, n))}, 70%, 60%)`;
/** A number from 0 to 1 that is the same for the same i: spreads things without randomness. */
const spread = (i, k = 0.6180339887) => (i * k) % 1;

function motionStep(at, n, step) {
  const els = [];
  for (let i = 0; i < n; i++) {
    const row = spread(i) * (H - 160) + 80;
    // each shape swings 800 px about its own place (spread over the frame), there and back twice a second: about 27 px
    // a frame, a long streak (an element's keys are timed from its own start)
    const c = 200 + spread(i, 0.7548776662) * (W - 400);
    const dir = i % 2 ? 1 : -1;
    const keys = [];
    for (let k = 0; k < STEP * 2; k++) keys.push({ prop: 'x', at: k / 2, dur: 0.5, to: c + (k % 2 ? -1 : 1) * dir * 400, ease: 'inOutSine' });
    els.push({
      id: `motion-${step}-${i}`,
      type: 'shape',
      start: at,
      end: at + STEP,
      motionBlur: true,
      props: { x: c - dir * 400, y: row, w: 120, h: 72, fill: hue(i, n), radius: 16 },
      anim: keys,
    });
  }
  return els;
}

function blurStep(at, n, step) {
  const els = [];
  for (let i = 0; i < n; i++)
    els.push({
      id: `blur-${step}-${i}`,
      type: 'shape',
      start: at,
      end: at + STEP,
      props: { x: W / 2 + (spread(i) - 0.5) * 200, y: H / 2 + (spread(i, 0.37) - 0.5) * 120, w: W, h: H, fill: hue(i, n), opacity: 0.25, blur: 20 },
      // the blur's radius changes every frame, so no frame can reuse the last one's filtered picture
      anim: [
        { prop: 'blur', at: 0, dur: STEP / 2, to: 60, ease: 'linear' },
        { prop: 'blur', at: STEP / 2, dur: STEP / 2, to: 20, ease: 'linear' },
      ],
    });
  return els;
}

function depthStep(at, n, step) {
  const els = [];
  const cols = Math.ceil(Math.sqrt(n * (16 / 9)));
  for (let i = 0; i < n; i++) {
    const c = i % cols,
      r = Math.floor(i / cols);
    els.push({
      id: `depth-${step}-${i}`,
      type: 'shape',
      start: at,
      end: at + STEP,
      props: {
        x: ((c + 0.5) * W) / cols,
        y: ((r + 0.5) * H) / Math.ceil(n / cols),
        // spread from far behind the focus to in front of it
        z: -600 + spread(i) * 1200,
        w: Math.max(80, W / cols - 12),
        h: Math.max(60, H / Math.ceil(n / cols) - 12),
        fill: hue(i, n),
        radius: 12,
      },
    });
  }
  return els;
}

export function heavyLadder() {
  const elements = [{ id: 'ground', type: 'shape', props: { x: W / 2, y: H / 2, w: W, h: H, fill: '#16161c' } }];
  const make = { motion: motionStep, blur: blurStep, depth: depthStep };
  for (const l of LADDERS)
    l.counts.forEach((n, step) => {
      const at = l.from + step * STEP;
      elements.push(...make[l.name](at, n, step));
      elements.push({
        id: `caption-${l.name}-${step}`,
        type: 'text',
        start: at,
        end: at + STEP,
        props: { x: W / 2, y: 60, text: `${l.name} ${n}`, fontSize: 48, color: '#ffffff', z: 0 },
      });
    });
  const depthAt = LADDERS.find((l) => l.name === 'depth').from;
  return {
    version: 2,
    meta: { title: 'heavy ladder', width: W, height: H, fps: FPS, duration: 36, background: '#16161c' },
    // the camera does nothing until the depth ladder: then its aperture is open and its focus sweeps from the far
    // cards to the near ones and back in every step, so every card's blur changes every frame
    camera: {
      props: { aperture: 0, focus: -600 },
      anim: [
        { prop: 'aperture', at: depthAt - 0.01, dur: 0.01, to: 0.05, ease: 'linear' },
        ...LADDERS.find((l) => l.name === 'depth').counts.flatMap((_, step) => {
          const at = depthAt + step * STEP;
          return [
            { prop: 'focus', at, dur: STEP / 2, to: 600, ease: 'inOutQuad' },
            { prop: 'focus', at: at + STEP / 2, dur: STEP / 2, to: -600, ease: 'inOutQuad' },
          ];
        }),
      ],
    },
    elements,
  };
}
