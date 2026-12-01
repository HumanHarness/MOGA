import { prog, inOut, keys, canvas, img, media } from './lib.js';
// 0:09.5–0:11.8 · the cover fades up from black zoomed onto its words, pulls out to the whole picture,
// blooms, then is pushed up by the next page. Zoom and focus keys measured off the original.
const lin = (x) => x;
export default async function setup(el, { w, h }) {
  const g = canvas(el, w, h);
  const im = await img(media('cover.webp'));
  const glow = document.createElement('canvas');
  glow.width = w / 4;
  glow.height = h / 4;
  const gg = glow.getContext('2d');
  gg.filter = 'blur(5px) brightness(1.15)';
  gg.drawImage(im, 0, 0, w / 4, h / 4);
  const wide = document.createElement('canvas');
  wide.width = w / 8;
  wide.height = h / 8;
  const wg = wide.getContext('2d');
  wg.filter = 'blur(4px)';
  wg.drawImage(im, 0, 0, w / 8, h / 8);
  return (lt) => {
    const t = lt + 9.533;
    g.fillStyle = '#ebe9e6';
    g.fillRect(0, 0, w, h);
    const K = [9.533, 9.8, 10.0, 10.3, 10.6, 11.0];
    const z = keys(
      t,
      [
        [K[0], 2.22],
        [K[1], 1.9],
        [K[2], 1.44],
        [K[3], 1.22],
        [K[4], 1.07],
        [K[5], 1.0],
      ],
      lin,
    );
    const fx = keys(
      t,
      [
        [K[0], 540],
        [K[1], 664],
        [K[2], 779],
        [K[3], 894],
        [K[4], 947],
        [K[5], 960],
      ],
      lin,
    );
    const fy = keys(
      t,
      [
        [K[0], 430],
        [K[1], 461],
        [K[2], 494],
        [K[3], 513],
        [K[4], 530],
        [K[5], 540],
      ],
      lin,
    );
    const up = inOut(prog(t, 11.53, 0.32)) * h;
    g.save();
    g.translate(w / 2, h / 2 - up);
    g.scale(z, z);
    g.translate(-fx, -fy);
    g.drawImage(im, 0, 0, w, h);
    const ga = keys(
      t,
      [
        [9.533, 0.45],
        [10.3, 0.5],
        [10.6, 1.0],
        [11.0, 0.95],
        [11.4, 0],
      ],
      inOut,
    );
    if (ga > 0.01) {
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = ga * 0.42;
      g.drawImage(glow, 0, 0, w, h);
      g.globalAlpha = ga * 0.3;
      g.drawImage(wide, 0, 0, w, h);
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
    }
    const dark = keys(
      t,
      [
        [9.533, 0.78],
        [9.65, 0.45],
        [9.85, 0],
      ],
      lin,
    );
    if (dark > 0) {
      g.fillStyle = `rgba(0,0,8,${dark})`;
      g.fillRect(0, 0, w, h);
    }
    g.restore();
  };
}
