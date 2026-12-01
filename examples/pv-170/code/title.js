import { prog, out3, div, typed, fonts, SANS, media, timeline, spring } from './lib.js';
// 0:17.3–0:25.1 · zooms in from black, "隆重介绍" typed, "Tobs" drops in letter by letter, its letters spread into
// "Team of Bots", the logo pops. Times are measured off the original (motion energy per frame).
const T0 = 17.333;
export default async function setup(el, { w, h }) {
  await fonts();
  const root = div(el, `left:0;top:0;width:${w}px;height:${h}px;background:#ebe9e6;overflow:hidden;font-family:${SANS};transform-origin:50% 50%`);
  const intro = div(root, `left:0;top:410px;width:${w}px;text-align:center`);
  const lab = div(intro, `position:relative;font:700 54px ${SANS};color:#3b6fe0;letter-spacing:.2em;height:64px;line-height:64px;padding-left:.2em`);
  const line = div(intro, `position:relative;font:800 96px ${SANS};color:#16171a;margin-top:27px;height:120px;line-height:120px`);
  const caret = '<span style="display:inline-block;width:5px;height:.9em;background:#3b6fe0;vertical-align:-.08em;margin-left:6px"></span>';
  // final "Team of Bots" layout, measured with the same font
  const word = 'Team of Bots',
    BLUE = new Set([0, 5, 6, 8]);
  const mc = document.createElement('canvas').getContext('2d');
  const lay = (str, size) => {
    mc.font = `800 ${size}px ${SANS}`;
    let x = w / 2 - mc.measureText(str).width / 2;
    return Array.from(str).map((c) => {
      const cw = mc.measureText(c).width;
      const o = { x, w: cw };
      x += cw;
      return o;
    });
  };
  const finX = lay(word, 156),
    tobX = lay('Tobs', 260);
  const TOBS_Y = 540 - 102,
    FIN_Y = 750 - 80;
  const letters = Array.from(word).map((c, i) =>
    div(root, `left:0;top:0;font:800 156px ${SANS};line-height:1;transform-origin:50% 60%;color:${BLUE.has(i) ? '#3b6fe0' : '#2a2b30'}`, c),
  );
  const tobs = Array.from('Tobs').map((c) => div(root, `left:0;top:0;font:800 260px ${SANS};line-height:1;color:#141417;transform-origin:50% 100%`, c));
  const SRC = { 0: 0, 5: 1, 8: 2, 11: 3 };
  const logo = div(
    root,
    `left:${w / 2 - 150}px;top:240px;width:300px;height:300px;transform-origin:50% 60%`,
    `<img src="${media('tobs-logo.webp')}" style="width:100%;height:100%;border-radius:22%;box-shadow:0 18px 40px -8px rgba(0,0,0,.28),0 0 0 6px #fff">`,
  );

  // the motion, as plain values Anime.js animates
  const cam = { s: 0.82, blur: 10, dim: 0.7 };
  const T = tobs.map(() => ({ y: -760, sy: 1 }));
  const L = letters.map((_, i) => {
    const from = SRC[i];
    return from === undefined
      ? { x: finX[i].x, y: FIN_Y + 40, s: 1, r: 0, o: 0 }
      : { x: tobX[from].x + (tobX[from].w - finX[i].w) / 2, y: TOBS_Y + 68, s: 1.67, r: 0, o: 0 };
  });
  const lg = { s: 0, y: -40, o: 0 };
  const out = { k: 0 };
  const a = timeline();
  // in from black: a small zoom that springs past full size once
  a.add(cam, { s: 1, ease: spring({ bounce: 0.3, duration: 500 }) }, 17.333).add(cam, { blur: 0, duration: 280 }, 17.333);
  a.add(cam, { dim: 1, duration: 90 }, 17.333);
  // Tobs: each letter falls (accelerating), squashes on landing and bounces once, 0.1 s apart
  T.forEach((o, i) => {
    const t0 = [19.74, 19.8, 19.88, 20.0][i]; // each letter lands about 0.23 s after it starts falling
    a.add(
      o,
      {
        y: [
          { to: 0, duration: 230, ease: 'in(2)' },
          { to: -34, duration: 110, ease: 'out(2)' },
          { to: 0, duration: 110, ease: 'in(2)' },
        ],
      },
      t0,
    );
    a.add(
      o,
      {
        sy: [
          { to: 0.8, duration: 60, ease: 'out(2)' },
          { to: 1, ease: spring({ bounce: 0.4, duration: 300 }) },
        ],
      },
      t0 + 0.23,
    );
  });
  // spread: T, o, b, s fly to Team / of / B / s with a turn and a spring, the rest rise in after them
  letters.forEach((_, i) => {
    if (SRC[i] !== undefined) {
      a.add(L[i], { o: { to: 1, duration: 1 } }, 21.72);
      // first the letters lean and drift apart at full size, then they shrink into place
      const from = SRC[i];
      a.add(
        L[i],
        {
          x: [
            { to: L[i].x + (from - 1.5) * 70, duration: 120, ease: 'out(2)' },
            { to: finX[i].x, ease: spring({ bounce: 0.22, duration: 380 }) },
          ],
          y: [
            { to: L[i].y + 30, duration: 120, ease: 'out(2)' },
            { to: FIN_Y, ease: spring({ bounce: 0.22, duration: 380 }) },
          ],
          s: [
            { to: 1.67, duration: 120 },
            { to: 1, ease: spring({ bounce: 0.2, duration: 380 }) },
          ],
        },
        21.72,
      );
      a.add(
        L[i],
        {
          r: [
            { to: i % 2 ? -14 : 12, duration: 150, ease: 'out(2)' },
            { to: 0, ease: spring({ bounce: 0.3, duration: 300 }) },
          ],
        },
        21.72,
      );
    } else {
      const AT = { 1: 22.0, 2: 22.04, 3: 22.08, 6: 22.1, 9: 22.24, 10: 22.29 };
      a.add(L[i], { y: FIN_Y, o: 1, ease: spring({ bounce: 0.2, duration: 300 }) }, AT[i] ?? 22.1);
    }
  });
  // the logo pops in above the name
  a.add(lg, { s: 1, y: 0, o: { to: 1, duration: 80 }, ease: spring({ bounce: 0.45, duration: 450 }) }, 23.38);
  a.add(out, { k: 1, duration: 350, ease: 'out(3)' }, 24.75);

  return (lt) => {
    const t = lt + T0;
    a.seek(t);
    root.style.transform = `scale(${cam.s})`;
    root.style.filter = (cam.blur > 0.05 ? `blur(${cam.blur}px)` : '') + (cam.dim < 0.999 ? ` brightness(${cam.dim})` : '');
    const blink = Math.floor(t * 2.4) % 2 === 0;
    lab.textContent = typed('隆重介绍', t, 17.4, 16);
    line.innerHTML = typed('一款基于 Bot 人机交互的产品', t, 17.75, 12.5) + (t < 19.75 && (t < 19.0 || blink) ? caret : '');
    // the line dims as the first letter falls past it, gone once it lands
    const away = prog(t, 19.8, 0.15);
    intro.style.opacity = t > 19.97 ? 0 : 1 - away * 0.55;
    tobs.forEach((e, i) => {
      e.style.opacity = t >= [19.74, 19.8, 19.88, 20.0][i] && t < 21.72 ? 1 : 0;
      e.style.transform = `translate(${tobX[i].x}px,${TOBS_Y + T[i].y}px) scaleY(${T[i].sy}) scaleX(${2 - T[i].sy})`;
    });
    const k = out3(out.k);
    letters.forEach((e, i) => {
      const o = L[i];
      e.style.opacity = o.o * (1 - k);
      e.style.transform = `translate(${o.x}px,${o.y - k * 40}px) rotate(${o.r}deg) scale(${o.s})`;
      e.style.filter = k > 0 ? `blur(${k * 8}px)` : '';
    });
    logo.style.opacity = lg.o * (1 - k);
    logo.style.transform = `translateY(${lg.y - k * 40}px) scale(${Math.max(0, lg.s)})`;
    logo.style.filter = k > 0 ? `blur(${k * 8}px)` : '';
  };
}
