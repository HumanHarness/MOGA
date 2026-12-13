import { readFileSync } from 'node:fs';
import { path, obj, scatter, transform } from './points.ts';

const line = scatter(path('M0 -1.1 L0.85 0 L0 1.1 L-0.85 0 Z'), 1600, 7);
const gem = scatter(obj(readFileSync(new URL('./gem.obj', import.meta.url), 'utf8')), line.length, 7);

export function frame(n) {
  if (!Number.isInteger(n) || n < 0 || n > 90) throw Error('Expected frame 0 through 90');
  const angle = (n * Math.PI) / 150;
  const c = Math.cos(angle),
    s = Math.sin(angle);
  const spin = transform(gem, [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0]);
  const tilt = (n / 90) ** 2 * 0.62;
  const a = Math.cos(tilt),
    b = Math.sin(tilt);
  const target = transform(spin, [1, 0, 0, 0, 0, a, -b, 0, 0, b, a, 0]);
  const points = line.map(({ index, x, y }) => {
    const p = target[index];
    const u = Math.min(1, Math.max(0, (n - (24 * index) / line.length) / 48));
    const w = u * u * (3 - 2 * u);
    return { ...p, x: x * (1 - w) + p.x * w, y: y * (1 - w) + p.y * w, z: p.z * w };
  });
  return transform(points, [108, 0, 0, 160, 0, -108, 0, 144, 0, 0, 1, 0]);
}

export function sheet() {
  const panels = [0, 32, 60, 90].map((n, k) => {
    const circles = frame(n)
      .sort((a, b) => a.z - b.z)
      .map(
        ({ index, x, y, z }) =>
          `<circle data-index="${index}" cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="${(1.2 + z * 0.6).toFixed(2)}" fill="${z < 0 ? '#7896fa' : '#79f3dc'}" opacity="${(0.66 + z * 0.3).toFixed(2)}"/>`,
      );
    return `<g transform="translate(${320 * k} 0)">${circles.join('')}</g>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="288" viewBox="0 0 1280 288"><rect width="1280" height="288" fill="#10142a"/>${panels.join('')}</svg>\n`;
}
