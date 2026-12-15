// The pages the converter writes for a code or an html element (issue #1358), drawn by the engine's outside renderer
// (docs/decisions/html-pages.md). The renderer's page clock (engine/src/outside/shim.js) runs before these pages'
// scripts and makes rAF, timers, Date, performance.now and animations follow the element's time, as the stage's code
// shim does (runtime/code.ts). What the stage gives a page beyond that is given here, in the page itself.
import { threeRoot } from '../runtime/code.ts';

export type CodePageConfig = { fps: number; width: number; height: number; seed: number; drive: string; theme: string; colors: Record<string, string> };

/** What a code page finds before its own scripts: MOGA_CODE as the stage's shim makes it (its time and params read from
 * the renderer's window.moga), Math.random seeded as the stage seeds it, and its own seek(t, params) or renderAt(t,
 * params) called with its params each frame and waited for (not with drive "clock", which steps the page instead).
 * Plain JavaScript in a string, so the page is the same bytes whichever host converts (Node, a browser bundle). */
const PRELUDE = `(function (cfg) {
  var W = window, m = W.moga, rs = cfg.seed >>> 0 || 1, at = 0;
  Math.random = function () {
    rs = (rs + 0x6d2b79f5) | 0;
    var x = Math.imul(rs ^ (rs >>> 15), 1 | rs);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  function bezier(u, p) {
    if (!(u > 0)) return 0;
    if (u >= 1) return 1;
    var x1 = p[0] || 0, y1 = p[1] || 0, x2 = p[2] == null ? 1 : p[2], y2 = p[3] == null ? 1 : p[3], lo = 0, hi = 1;
    function bx(s) { return 3 * (1 - s) * (1 - s) * s * x1 + 3 * (1 - s) * s * s * x2 + s * s * s; }
    for (var i = 0; i < 40; i++) { var mid = (lo + hi) / 2; if (bx(mid) < u) lo = mid; else hi = mid; }
    var s = (lo + hi) / 2;
    return 3 * (1 - s) * (1 - s) * s * y1 + 3 * (1 - s) * s * s * y2 + s * s * s;
  }
  W.MOGA_CODE = {
    fps: cfg.fps, width: cfg.width, height: cfg.height, logicalWidth: cfg.width, logicalHeight: cfg.height,
    previewScale: 1, seed: cfg.seed, theme: cfg.theme, colors: cfg.colors, bezier: bezier,
    get t() { return at; },
    get params() { return m ? m.params : {}; }
  };
  var own, renderAt, pending, stepped = cfg.drive === 'clock';
  function seek(t) {
    at = t;
    var r = (own || renderAt)(t, m ? m.params : {});
    if (r && typeof r.then === 'function') pending = r;
  }
  Object.defineProperty(W, 'seek', { configurable: true, get: function () { return !stepped && (own || renderAt) ? seek : undefined; }, set: function (f) { own = f; } });
  Object.defineProperty(W, 'renderAt', { configurable: true, get: function () { return renderAt; }, set: function (f) { renderAt = f; } });
  if (m) m.onFrame(function (t) { at = t; var r = pending; pending = undefined; return r; });
})`;

/** A code element's page: the author's markup after the prelude, with MOGA's three.js and project files where the
 * stage finds them (runtime/code.ts codePage, `base` the project from the page). */
export function codePage(html: string, cfg: CodePageConfig, base: string): string {
  const three = threeRoot(base);
  const imports = { three: `${three}build/three.module.js`, 'three/addons/': `${three}examples/jsm/` };
  // a project file ("/media/x") as "./media/x": <base> already points at the project and every relative URL of the page
  // resolves against it, so `base` is not put in front again (#1496); "./", since a module import of a bare "media/x"
  // is a package name, not a path
  const body = html.replace(/(["'(=]\s*)\/media\//g, '$1./media/');
  return (
    '<!doctype html><html><head><meta charset="utf-8"><meta name="color-scheme" content="light dark">' +
    `<base href="${base}">` +
    (/<script[^>]+type=["']importmap["']/.test(body) ? '' : `<script type="importmap">${JSON.stringify({ imports })}</script>`) +
    `<script>${PRELUDE}(${JSON.stringify(cfg)});</script>` +
    '<style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:transparent}</style>' +
    `</head><body>${body}</body></html>\n`
  );
}

/** How an html element's piece is laid out and built each frame, as the stage does (runtime/runtime.ts): its natural
 * width (its root's own) scaled to the box's, and with param build, its blocks (the first level with several
 * children) fading and rising in one after another, buildGap apart. Plain JavaScript, as PRELUDE. */
const BUILD = `(function (box) {
  var f = document.getElementById('frozen'), root = f.firstElementChild;
  var native = parseFloat((root && root.style.width) || '') || box.w;
  // scaled to the box's width: the page's own (an element keyed in size loads again at each size), else box.w
  function fit() {
    var w = window.innerWidth || box.w, k = w && native ? w / native : 1;
    f.style.transform = k === 1 ? '' : 'scale(' + k + ')';
  }
  fit();
  var at = root;
  while (at && at.children.length === 1) at = at.firstElementChild;
  var blocks = at ? Array.prototype.slice.call(at.children) : [];
  if (window.moga) window.moga.onFrame(function (t, p) {
    fit();
    if (p.build !== undefined && p.build >= 0) {
      var gap = p.buildGap == null ? 0.12 : p.buildGap;
      blocks.forEach(function (b, i) {
        var q = Math.min(1, Math.max(0, (t - p.build - i * gap) / 0.5)), eased = 1 - Math.pow(1 - q, 3);
        b.style.opacity = String(eased);
        b.style.translate = '0 ' + (24 * (1 - eased)).toFixed(2) + 'px';
      });
    }
    return Promise.all(Array.prototype.map.call(f.querySelectorAll('img'), function (i) { return i.decode().catch(function () {}); }));
  });
})`;

/** An html element's page: its kept site's fonts, its piece, and the layout and build the stage gives it. */
export function htmlPage(piece: string, fonts: string[], base: string, w: number, h: number): string {
  return (
    '<!doctype html><html><head><meta charset="utf-8">' +
    `<base href="${base}">` +
    fonts.map((f) => `<link rel="stylesheet" href="${f.replace(/^\//, '')}">`).join('') +
    `<style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:transparent}#frozen{transform-origin:0 0}</style>` +
    `</head><body><div id="frozen">${piece}</div>` +
    `<script>${BUILD}(${JSON.stringify({ w, h })});</script>` +
    '</body></html>\n'
  );
}

const BLOCK = /<script\s+type=["']application\/moga\+json["']/i;

/** A page with the parameters its element keys declared (docs/decisions/html-pages.md section 2): an undeclared one
 * is not passed, and lint calls it an error. A page that declares its own keeps its block. */
export function declare(page: string, params: Record<string, { type: string; default: unknown }>): string {
  if (!Object.keys(params).length || BLOCK.test(page)) return page;
  const block = `<script type="application/moga+json">${JSON.stringify({ params }).replace(/</g, '\\u003c')}</script>`;
  return page.replace(/<head>/i, (h) => h + block);
}
