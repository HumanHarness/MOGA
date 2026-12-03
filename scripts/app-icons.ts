// Draws the app icons a person can pick in Settings (studio/features/app-icon.ts) from the packaged icon
// (studio/art/app-icon.svg: its tile and the MOGA mark): one per theme colour in light and dark, a vivid one per theme
// colour, and fixed monochrome ones. Writes the Studio's previews (studio/art/icons/<id>.png, 128 px) and what the
// app's Rust shows in the Dock and the taskbar (studio/ext/moga-native/icons/: mac/<id>.png 512 px on the macOS icon
// grid, win/<id>.png 256 px and win/<id>-32.png cut closer to the tile). Edit the looks here, run
// `node scripts/app-icons.ts`, commit the PNGs.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const REPO = path.resolve(import.meta.dirname, '..');
const src = fs.readFileSync(path.join(REPO, 'studio/art/app-icon.svg'), 'utf8');
const [tile, mark] = [...src.matchAll(/d="([^"]*)"/g)].map((m) => m[1]!);
// where app-icon.svg places the mark on the tile
const markT = /<path transform="([^"]*)"/.exec(src)![1]!;

const svg = (defs: string, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><defs><clipPath id="tile"><path d="${tile}"/></clipPath>${defs}</defs>${body}</svg>`;
const Tile = (fill: string, extra = '') => `<path d="${tile}" fill="${fill}" ${extra}/>`;
const Mark = (fill: string, extra = '') => `<path transform="${markT}" d="${mark}" fill="${fill}" ${extra}/>`;
const grain = (id: string, amt: number, freq = 0.9) =>
  `<filter id="${id}" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="${freq}" numOctaves="3" seed="7" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/><feComponentTransfer><feFuncA type="discrete" tableValues="0 0 0 0 0 0 1 1"/><feFuncR type="linear" slope="0" intercept="0.1"/><feFuncG type="linear" slope="0" intercept="0.09"/><feFuncB type="linear" slope="0" intercept="0.08"/></feComponentTransfer><feComponentTransfer><feFuncA type="linear" slope="${amt}"/></feComponentTransfer></filter>`;
const grainLayer = (id: string) => `<rect width="1024" height="1024" filter="url(#${id})" clip-path="url(#tile)"/>`;
const sheen = (id: string, a = 0.35) =>
  `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="${a}"/><stop offset="0.5" stop-color="#fff" stop-opacity="0"/></linearGradient>`;
const dropShadow = (id: string, op: number, dy = 18, blur = 22, color = '#000') =>
  `<filter id="${id}" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="${dy}" stdDeviation="${blur}" flood-color="${color}" flood-opacity="${op}"/></filter>`;

// Theme colours, from the Studio's schemes (studio/themes.json): light is today's icon (the primary-container tile and
// the primary mark), dark a near-black tile with the dark scheme's primary mark, vivid the vibrant primary as the tile.
type Roles = Record<string, string>;
const SCHEMES = (JSON.parse(fs.readFileSync(path.join(REPO, 'studio/themes.json'), 'utf8')) as { schemes: Record<string, { light: Roles; dark: Roles }> })
  .schemes;
const seeds = Object.fromEntries(
  ['classic-blue', 'mist-purple', 'forest-green', 'warm-amber'].map((seed) => {
    const tonal = SCHEMES[`${seed}/tonal-spot`]!;
    const vibrant = SCHEMES[`${seed}/vibrant`]!;
    return [
      seed,
      {
        name: seed,
        l: [tonal.light['primary-container']!, tonal.light.primary!],
        d: [tonal.dark.primary!, tonal.dark['primary-container']!],
        v: vibrant.light.primary!,
      },
    ];
  }),
);
const icons: { id: string; group: string; name: string; note?: string; svg: string }[] = [];
for (const [id, s] of Object.entries(seeds)) {
  icons.push({
    id: `${id}`,
    group: 'theme',
    name: s.name,
    svg: svg(`${sheen('sh', 0.28)}`, Tile(s.l[0]) + Tile('url(#sh)') + Mark(s.l[1])),
  });
  icons.push({
    id: `${id}-vivid`,
    group: 'vivid',
    name: `${s.name} (vivid)`,
    svg: svg(
      `<linearGradient id="bg" x1="0" y1="0" x2="0.3" y2="1"><stop offset="0" stop-color="${mix(s.v, '#ffffff', 0.18)}"/><stop offset="1" stop-color="${mix(s.v, '#000000', 0.25)}"/></linearGradient>` +
        dropShadow('ds', 0.35, 14, 18),
      Tile('url(#bg)') + Mark(s.l[0], 'filter="url(#ds)"'),
    ),
  });
  icons.push({
    id: `${id}-dark`,
    group: 'theme-dark',
    name: `${s.name} (dark)`,
    svg: svg(
      `<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a2b33"/><stop offset="1" stop-color="#0d0e12"/></linearGradient>` +
        `<linearGradient id="mk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${s.d[0]}"/><stop offset="1" stop-color="${mix(s.d[0], s.d[1], 0.35)}"/></linearGradient>`,
      Tile('url(#bg)') + Mark('url(#mk)'),
    ),
  });
}

// Monochrome and textured.
icons.push({
  id: 'graphite',
  group: 'mono',
  name: 'Graphite',
  note: 'Brushed dark tile, polished silver mark',
  svg: svg(
    `<linearGradient id="bg" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stop-color="#3c3d43"/><stop offset="1" stop-color="#111215"/></linearGradient>` +
      `<linearGradient id="mk" x1="0" y1="0" x2="0.3" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="0.45" stop-color="#c9cbd1"/><stop offset="0.55" stop-color="#9b9ea6"/><stop offset="1" stop-color="#e3e5ea"/></linearGradient>` +
      `<filter id="br" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.002 0.7" numOctaves="2" seed="3"/><feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0.09 0"/></filter>` +
      dropShadow('ds', 0.55, 16, 18),
    Tile('url(#bg)') + `<rect width="1024" height="1024" filter="url(#br)" clip-path="url(#tile)"/>` + Mark('url(#mk)', 'filter="url(#ds)"'),
  ),
});
icons.push({
  id: 'onyx',
  group: 'mono',
  name: 'Onyx',
  note: 'Pure black, flat white mark',
  svg: svg(
    `<linearGradient id="rim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.22"/><stop offset="0.12" stop-color="#fff" stop-opacity="0"/></linearGradient>`,
    Tile('#050506') + Tile('url(#rim)') + Mark('#f5f5f7'),
  ),
});
icons.push({
  id: 'porcelain',
  group: 'mono',
  name: 'Porcelain',
  note: 'Soft white tile, deep ink mark',
  svg: svg(
    `<radialGradient id="bg" cx="0.35" cy="0.25" r="0.9"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#e2e2de"/></radialGradient>` +
      `<linearGradient id="mk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b2c31"/><stop offset="1" stop-color="#0b0b0d"/></linearGradient>` +
      dropShadow('ds', 0.22, 20, 26),
    Tile('url(#bg)') + Mark('url(#mk)', 'filter="url(#ds)"'),
  ),
});
icons.push({
  id: 'chrome',
  group: 'mono',
  name: 'Chrome',
  note: 'Brushed aluminium, engraved mark',
  svg: svg(
    `<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f2f3f5"/><stop offset="0.5" stop-color="#b9bcc2"/><stop offset="1" stop-color="#8d9097"/></linearGradient>` +
      `<filter id="br" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.0015 0.9" numOctaves="2" seed="11"/><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.18 0"/></filter>` +
      `<linearGradient id="mk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2d2f34"/><stop offset="1" stop-color="#4a4d54"/></linearGradient>` +
      `<filter id="emb" x="-10%" y="-10%" width="120%" height="120%"><feOffset dy="6" in="SourceAlpha" result="o"/><feFlood flood-color="#fff" flood-opacity="0.8"/><feComposite in2="o" operator="in" result="hi"/><feMerge><feMergeNode in="hi"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`,
    Tile('url(#bg)') + `<rect width="1024" height="1024" filter="url(#br)" clip-path="url(#tile)"/>` + Mark('url(#mk)', 'filter="url(#emb)"'),
  ),
});
icons.push({
  id: 'paper',
  group: 'mono',
  name: 'Paper',
  note: 'Grainy off-white, printed ink',
  svg: svg(
    grain('gr', 0.22, 0.75) +
      `<filter id="rough"><feTurbulence type="fractalNoise" baseFrequency="0.04" numOctaves="2" seed="5"/><feDisplacementMap in="SourceGraphic" scale="9"/></filter>`,
    Tile('#efece4') + `<g filter="url(#rough)">${Mark('#1c1b19')}</g>` + grainLayer('gr'),
  ),
});
icons.push({
  id: 'glass',
  group: 'mono',
  name: 'Smoked glass',
  note: 'Black tile, frosted glass mark',
  svg: svg(
    `<radialGradient id="bg" cx="0.5" cy="0.1" r="1"><stop offset="0" stop-color="#2a2a2e"/><stop offset="1" stop-color="#030304"/></radialGradient>` +
      `<linearGradient id="mk" x1="0" y1="0" x2="0.2" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.55"/><stop offset="1" stop-color="#fff" stop-opacity="0.12"/></linearGradient>` +
      `<linearGradient id="st" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.9"/><stop offset="0.5" stop-color="#fff" stop-opacity="0.15"/><stop offset="1" stop-color="#fff" stop-opacity="0.4"/></linearGradient>`,
    Tile('url(#bg)') + Mark('url(#mk)') + Mark('none', 'stroke="url(#st)" stroke-width="10"'),
  ),
});

function mix(a: string, b: string, t: number) {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return (
    '#' +
    x
      .map((v, i) =>
        Math.round(v + (y[i]! - v) * t)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}

// Draw each at the sizes the app needs; Windows icons are cut closer to the tile, as Windows icons fill their square.
const PREVIEW = path.join(REPO, 'studio/art/icons');
const NATIVE = path.join(REPO, 'studio/ext/moga-native/icons');
for (const d of [PREVIEW, `${NATIVE}/mac`, `${NATIVE}/win`]) fs.mkdirSync(d, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage();
const shoot = async (svgText: string, size: number, file: string, crop = false) => {
  const s = crop ? svgText.replace('viewBox="0 0 1024 1024"', 'viewBox="60 60 904 904"') : svgText;
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${s}`);
  await page.screenshot({ path: file, omitBackground: true });
};
for (const i of icons) {
  await shoot(i.svg, 128, `${PREVIEW}/${i.id}.png`);
  await shoot(i.svg, 512, `${NATIVE}/mac/${i.id}.png`);
  await shoot(i.svg, 256, `${NATIVE}/win/${i.id}.png`, true);
  await shoot(i.svg, 32, `${NATIVE}/win/${i.id}-32.png`, true);
}
await browser.close();
console.log(`${icons.length} icons: ${icons.map((i) => i.id).join(', ')}`);
