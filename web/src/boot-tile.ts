// The page's loading tile (vite.config.ts bootTile) plays the M3 Expressive loading indicator while the browser fetches
// the Studio: the same shapes, pace and wall clock as the Studio's launch mark (studio/ui/indicator.ts, drawn by
// studio/ui/logo.tsx), so the launch takes over on the frame the tile was showing. Inlined in the page, before
// anything else runs. Asked for less motion, the tile keeps the still soft-burst.
import { indicatorNow } from '../../studio/ui/indicator.ts';

const path = document.querySelector<SVGPathElement>('#moga-boot path');
if (path && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const box = path.ownerSVGElement!.viewBox.baseVal;
  const size = Number(path.dataset.size);
  const o = (box.width - size) / 2;
  const draw = () => {
    if (!path.isConnected) return;
    const { shape, angle } = indicatorNow();
    let d = '';
    for (let i = 0; i < shape.length; i += 2) d += `${i ? 'L' : 'M'}${(o + shape[i]! * size).toFixed(1)} ${(o + shape[i + 1]! * size).toFixed(1)}`;
    path.setAttribute('d', `${d}Z`);
    path.setAttribute('transform', `rotate(${angle.toFixed(2)} ${box.width / 2} ${box.height / 2})`);
    requestAnimationFrame(draw);
  };
  draw();
}
