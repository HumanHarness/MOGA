import { prog, out3, keys, timeline, spring, canvas, fonts, SANS, MONO } from './lib.js';
// 0:00–0:09.5 · "你的 AI 正在更新" on black, a progress bar that turns into a pixel rainbow, floods the screen, 100%
const FC = ['#fe3b3b', '#ff9a21', '#ffe03e', '#3ccf6e', '#30a8fd', '#7b5afd'];
const RB = ['#ff2d2d', '#ff9a1f', '#ffe11f', '#3ed13e', '#2b8cff', '#7a3dff'];
export default async function setup(el, { w, h }) {
  await fonts();
  const g = canvas(el, w, h);
  const X0 = 594,
    X1 = 1326,
    Y = 615,
    BW = X1 - X0;
  const P = (t) =>
    keys(
      t,
      [
        [1.9, 0],
        [3.0, 0.05],
        [4.5, 0.12],
        [6.0, 0.21],
        [7.0, 0.42],
        [7.8, 0.66],
        [8.3, 0.87],
        [8.5, 1],
      ],
      (x) => x,
    );
  const px = 12; // rainbow pixel size
  function rainbowBand(x0, x1, yc, phase, alpha = 1) {
    // a nyan tail: six stripes, each column stepping up or down by one pixel
    for (let x = x0; x < x1; x += px) {
      const step = Math.floor((x - phase) / (px * 4)) % 2 === 0 ? 0 : px / 2;
      RB.forEach((c, i) => {
        g.fillStyle = c;
        g.globalAlpha = alpha;
        g.fillRect(x, yc - 3 * (px / 2) + i * (px / 2) + step - px / 4, px, px / 2 + 0.5);
      });
    }
    g.globalAlpha = 1;
  }
  // the 100% box pops in tilted and springs upright (Anime.js)
  const box = { s: 0.35, r: -4, o: 0 };
  const mo = timeline()
    .add(box, { s: 1, ease: spring({ bounce: 0.35, duration: 300 }) }, 8.98)
    .add(box, { r: 1, ease: spring({ bounce: 0.3, duration: 450 }) }, 8.98)
    .add(box, { o: 1, duration: 40 }, 8.98);
  return (t) => {
    mo.seek(t);
    g.fillStyle = '#121317';
    g.fillRect(0, 0, w, h);
    const a = out3(prog(t, 0.25, 0.5));
    if (t < 8.53) {
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.globalAlpha = a;
      g.fillStyle = '#f3f3f5';
      g.font = `800 80px ${SANS}`;
      g.fillText('你的 AI 正在更新', w / 2, 426);
      g.fillStyle = '#9a9ca6';
      g.font = `500 30px ${SANS}`;
      g.fillText('请不要关机', w / 2, 520);
      const b = out3(prog(t, 1.4, 0.5));
      if (b > 0) {
        const p = P(t);
        g.globalAlpha = b;
        g.fillStyle = '#2a2c33';
        g.beginPath();
        g.roundRect(X0, Y - 7, BW, 14, 7);
        g.fill();
        const head = X0 + BW * p;
        if (p < 0.1) {
          g.fillStyle = '#f3f3f5';
          g.beginPath();
          g.roundRect(X0, Y - 7, head - X0, 14, 7);
          g.fill();
        } else rainbowBand(X0, head, Y, t * 240);
        // glowing head
        g.shadowColor = '#fff';
        g.shadowBlur = 24;
        g.fillStyle = '#fff';
        g.fillRect(head - 16, Y - 16, 32, 32);
        g.shadowBlur = 0;
        g.textAlign = 'left';
        g.fillStyle = '#7d808a';
        g.font = `400 24px ${MONO}`;
        g.fillText(`${Math.round(p * 100)}%  ·  SESSION → BOT`, X0, Y + 54);
      }
      g.globalAlpha = 1;
      return;
    }
    // the flood (measured off the original): a grey flash, then fat rainbow tails (six 20px stripes,
    // 44px columns that step up and down) race right in a wedge centred on the bar, then fill the screen
    const flash =
      t < 8.8
        ? keys(t, [
            [8.5, 0],
            [8.533, 1],
            [8.8, 0],
          ])
        : 0;
    const mix = (c0, c1, k) => c0.map((v, i) => Math.round(v + (c1[i] - v) * k));
    g.fillStyle = `rgb(${mix([18, 19, 23], [69, 71, 75], flash).join(',')})`;
    g.fillRect(0, 0, w, h);
    if (t < 8.68) {
      g.globalAlpha = 1 - prog(t, 8.55, 0.12);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = '#9a9ca6';
      g.font = `800 80px ${SANS}`;
      g.fillText('你的 AI 正在更新', w / 2, 426);
      g.globalAlpha = 1;
    }
    const S = 20,
      PITCH = 132,
      CW = 44,
      YC = 465;
    const R = keys(
      t,
      [
        [8.55, 120],
        [8.6, 480],
        [8.7, 1390],
        [8.8, 1880],
        [8.9, 2900],
        [9.0, 4300],
      ],
      (x) => x,
    );
    const zm = keys(t, [
      [8.6, 1.2],
      [8.8, 1.0],
    ]);
    if (t < 8.67) {
      // the finished bar is still there under the flash
      g.globalAlpha = 1 - prog(t, 8.6, 0.07);
      g.fillStyle = '#fff';
      g.shadowColor = '#fff';
      g.shadowBlur = 24;
      g.fillRect(1326 - 16, 615 - 16, 32, 32);
      g.shadowBlur = 0;
      FC.forEach((c, i) => {
        g.fillStyle = c;
        g.fillRect(594, 615 - 9 + i * 3, 732, 3);
      });
      g.globalAlpha = 1;
    }
    g.save();
    g.translate(0, 540);
    g.scale(zm, zm);
    g.translate(0, -540);
    for (let k = -5; k <= 4; k++) {
      const top = YC + k * PITCH;
      const d = Math.abs(k);
      const reach = R - (d * 330 + d * d * 30);
      if (reach <= 0) continue;
      const off = (t * 1100 + k * 22) % (CW * 2);
      for (let x = -CW * 2 + off; x < Math.min(w, reach); x += CW) {
        const up = Math.round((x - off) / CW) % 2 === 0 ? 0 : 8;
        const cw = Math.min(CW, reach - x);
        FC.forEach((c, i) => {
          g.fillStyle = c;
          g.fillRect(x, top + up + i * S, cw + 0.5, S);
        });
      }
    }
    g.restore();
    if (t >= 8.98) {
      const s = box.s,
        rot = (box.r * Math.PI) / 180;
      g.save();
      g.translate(w / 2, h / 2);
      g.rotate(rot);
      g.scale(s, s);
      const bw = 888,
        bh = 276;
      g.shadowColor = 'rgba(0,0,0,.35)';
      g.shadowBlur = 30;
      g.shadowOffsetY = 10;
      g.fillStyle = '#121317';
      g.beginPath();
      g.roundRect(-bw / 2, -bh / 2, bw, bh, 40);
      g.fill();
      g.shadowColor = 'transparent';
      g.strokeStyle = '#fff';
      g.lineWidth = 8;
      g.stroke();
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = '#fff';
      g.font = `800 104px ${SANS}`;
      g.fillText('100%', 0, -26);
      g.font = `500 32px ${SANS}`;
      g.fillStyle = '#e4e5ea';
      g.fillText('迎接一个新的世界', 0, 66);
      g.restore();
    }
    // hand off to the cover: everything blurs out
    const bl = prog(t, 9.3, 0.23);
    el.firstChild.style.filter = bl > 0 ? `blur(${bl * 26}px)` : '';
    el.firstChild.style.transform = bl > 0 ? `scale(${1 + 0.18 * bl * bl})` : '';
  };
}
