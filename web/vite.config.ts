import { exampleHashes, nodeHost } from '../engine/convert-host.ts';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { build, defineConfig, type Connect, type Plugin } from 'vite';
import { relay } from './worker.ts';
import { resolveWebHubUrl } from './src/hub-config.ts';
import { hideConsent, readSiteStyle } from '../ops/site-style.ts';
import { contentKey, moduleCode } from '../ops/components.ts';
import { nodePolyfills } from 'vite-plugin-node-polyfills';
import { parse as parseYaml } from 'yaml';
import { deckStage } from '../ops/presentation-deck.ts';
import { writeFileAtomic } from '../ops/write-atomic.ts';

// The web version (DP9): MOGA's operations run in the tab. The Node modules they use are swapped for browser ones
// (src/node/), and the modules that start processes (ops/render.ts, ops/chromium.ts, agent/engines.ts) for their tab versions.
const web = import.meta.dirname;
const repo = path.resolve(web, '..');
const node = (f: string) => path.join(web, 'src/node', f);
// every file is compiled with the site's settings: studio/tsconfig.json extends one nsh generates (studio/.nsh/), which a
// checkout without nsh (CI) does not have
const TSCONFIG = path.join(web, 'tsconfig.json');

// The stage page is runtime/stage.html with paths from web/, plus inspect (render-level checks) and the frame capture.
function stagePage(): Plugin {
  const write = () => {
    const src = fs.readFileSync(path.join(repo, 'runtime/stage.html'), 'utf8');
    // web/ sits beside runtime/, so the page's ../ paths hold as they are
    const out = src
      .replace(/src="(runtime|host)\.ts"/g, 'src="../runtime/$1.ts"')
      .replace(
        '</body>',
        '    <script type="module" src="../runtime/inspect.ts"></script>\n    <script type="module" src="./src/stage-capture.ts"></script>\n    <script type="module" src="./src/stage-bridge.ts"></script>\n  </body>',
      )
      .replace('<head>', '<head>\n    <!-- generated from runtime/stage.html by web/vite.config.ts; do not edit -->');
    // Concurrent Vite builds read this shared input while each build initializes its plugins.
    writeFileAtomic(path.join(web, 'stage.html'), out);
  };
  write();
  return { name: 'moga-stage-page', buildStart: write };
}

// The engine's stage page is runtime/engine-stage.html with paths from web/: the web Studio's preview (#2236).
function engineStagePage(): Plugin {
  const write = () => {
    const src = fs.readFileSync(path.join(repo, 'runtime/engine-stage.html'), 'utf8');
    const out = src
      .replace('src="./engine-stage.ts"', 'src="../runtime/engine-stage.ts"')
      .replace('<head>', '<head>\n    <!-- generated from runtime/engine-stage.html by web/vite.config.ts; do not edit -->');
    writeFileAtomic(path.join(web, 'engine-stage.html'), out);
  };
  write();
  return { name: 'moga-engine-stage-page', buildStart: write };
}

// The tab has no esbuild, so the components of the official sample projects (@moga/sample, @moga/sample-en, from
// examples/; their @m3e packages, in TypeScript) and the Tobs teaser are built here, as the desktop builds them, and the
// tab finds each build by what it was made from (ops/components.ts contentKey) when one is opened from the Marketplace.
const PREBUILT = 'virtual:moga-prebuilt';
function prebuiltComponents(): Plugin {
  return {
    name: 'moga-prebuilt-components',
    resolveId: (id) => (id === PREBUILT ? '\0' + PREBUILT : null),
    load(id) {
      if (id !== '\0' + PREBUILT) return null;
      const builds: Record<string, string> = {};
      const dirs = ['sample', 'sample-en', 'tobs'].map((n) => path.join(repo, 'examples', n));
      for (const dir of dirs) {
        const comps = path.join(dir, 'components');
        if (!fs.existsSync(comps)) continue;
        for (const tag of fs.readdirSync(comps)) {
          const folder = path.join(comps, tag);
          if (!fs.statSync(folder).isDirectory()) continue;
          for (const f of fs.readdirSync(folder)) this.addWatchFile(path.join(folder, f));
          builds[contentKey(folder)] = moduleCode(dir, tag);
        }
      }
      // a project published with an earlier version of a sample's component (the Hub's @moga/motion-poster holds
      // m3e-shape as it was before #846) draws with the current one, which takes the same props: no old build is kept
      const upgrades = path.join(repo, 'web/component-upgrades.json');
      this.addWatchFile(upgrades);
      for (const [tag, keys] of Object.entries(JSON.parse(fs.readFileSync(upgrades, 'utf8')) as Record<string, string[]>)) {
        if (tag === '//') continue;
        const now = builds[contentKey(path.join(repo, 'examples/sample/components', tag))];
        if (!now) throw new Error(`web/component-upgrades.json: no sample component ${tag}`);
        for (const k of keys) builds[k] = now;
      }
      // Only hashes travel to the tab. A downloaded package cannot vouch for its own equivalence to an original.
      const examples = exampleHashes(repo, (file) => this.addWatchFile(file));
      this.addWatchFile(path.join(repo, 'runtime/component-host.ts'));
      return `export const examples = ${JSON.stringify(examples)}; export const host = ${JSON.stringify(nodeHost(repo, repo).hostJs())}; export default ${JSON.stringify(builds)};`;
    },
  };
}

// The worker and page both load these trusted bytes lazily when a person exports an offline deck.
const DECK_STAGE = 'virtual:moga-deck-stage';
function prebuiltDeckStage(): Plugin {
  return {
    name: 'moga-prebuilt-deck-stage',
    resolveId: (id) => (id === DECK_STAGE ? '\0' + DECK_STAGE : null),
    load: (id) => (id === '\0' + DECK_STAGE ? `export default ${JSON.stringify(deckStage())};` : null),
  };
}

// ops/render.ts, ops/chromium.ts, ops/ffmpeg.ts, ops/sound-export.ts and agent/engines.ts start Chromium, ffmpeg and agent processes, ops/media-read.ts
// runs ffprobe and ffmpeg, ops/sheet.ts tiles stills with ffmpeg, ops/webp.ts and ops/jpeg.ts read their WebAssembly
// from disk, ops/speech-job.ts starts a process to transcribe in, and the speech model's files and runtime (ops/speech/files.ts, runtime.ts) live in the MOGA home and Node;
// the tab has its own versions
function tabModules(): Plugin {
  const swap: Record<string, string> = {
    [path.join(repo, 'ops/render.ts')]: path.join(web, 'src/render.ts'),
    [path.join(repo, 'ops/engine-draw.ts')]: path.join(web, 'src/engine-draw.ts'),
    [path.join(repo, 'ops/sound-export.ts')]: path.join(web, 'src/sound-export.ts'),
    [path.join(repo, 'agent/engines.ts')]: path.join(web, 'src/engines.ts'),
    [path.join(repo, 'ops/chromium.ts')]: path.join(web, 'src/chromium.ts'),
    [path.join(repo, 'ops/ffmpeg.ts')]: path.join(web, 'src/ffmpeg.ts'),
    [path.join(repo, 'ops/media-read.ts')]: path.join(web, 'src/media-read.ts'),
    [path.join(repo, 'ops/webp.ts')]: path.join(web, 'src/webp.ts'),
    [path.join(repo, 'ops/jpeg.ts')]: path.join(web, 'src/jpeg.ts'),
    [path.join(repo, 'ops/sheet.ts')]: path.join(web, 'src/sheet.ts'),
    [path.join(repo, 'ops/speech-job.ts')]: path.join(web, 'src/speech-job.ts'),
    [path.join(repo, 'ops/sound-decode.ts')]: path.join(web, 'src/sound-decode.ts'),
    [path.join(repo, 'ops/denoise-job.ts')]: path.join(web, 'src/denoise-job.ts'),
    [path.join(repo, 'ops/speech/files.ts')]: path.join(web, 'src/speech-files.ts'),
    [path.join(repo, 'ops/speech/runtime.ts')]: path.join(web, 'src/speech-runtime.ts'),
  };
  return {
    name: 'moga-tab-modules',
    enforce: 'pre',
    async resolveId(source, importer) {
      if (!importer || !source.startsWith('.')) return null;
      const abs = path.resolve(path.dirname(importer), source);
      return swap[abs] ?? null;
    },
  };
}

/** A Rust crate's Wasm build (wasm-bindgen --target web) the tab imports by URL, never bundled: its glue loads its .wasm
 * itself, beside it (import.meta.url). */
type WasmPkg = {
  /** what the tab's code imports, as the desktop's stage server serves it */
  url: string;
  /** the build's folder in the repository, relative, and where the dev server serves it */
  dir: string;
  /** its glue, then its .wasm */
  files: [string, string];
  /** the site's folder it is copied to, under a name of its bytes (<site>/<hash>/), cached for good like assets/ */
  site: string;
  /** what the tab cannot do without it, and how to build it */
  missing: string;
};
/** MOGA's engine (engine/pkg): what draws TSX in the tab (web/src/engine-draw.ts, runtime/engine-serve.ts). */
const ENGINE_PKG: WasmPkg = {
  url: '/engine/pkg/moga_gpu.js',
  dir: 'engine/pkg',
  files: ['moga_gpu.js', 'moga_gpu_bg.wasm'],
  site: 'engine',
  missing: 'draws no TSX in the tab (build it: node scripts/engine-wasm.ts)',
};
/** The denoiser (engine/denoise/pkg): what takes a sound's noise out in the tab (web/src/denoise-job.ts), loaded the
 * first time one is, so a visit that takes none out never fetches it. */
const DENOISE_PKG: WasmPkg = {
  url: '/engine/denoise/pkg/moga_denoise.js',
  dir: 'engine/denoise/pkg',
  files: ['moga_denoise.js', 'moga_denoise_bg.wasm'],
  site: 'denoise',
  missing: 'takes no noise out in the tab (build it: node scripts/engine-wasm.ts denoise)',
};

/** Where `pkg` is in the site, or null when it is not built (CI jobs that build no Rust): the import then fails in the
 * tab with a clear error. */
function pkgPath(pkg: WasmPkg): string | null {
  const abs = path.join(repo, pkg.dir);
  if (!pkg.files.every((f) => fs.existsSync(path.join(abs, f)))) return null;
  const h = createHash('sha256');
  for (const f of pkg.files) h.update(fs.readFileSync(path.join(abs, f)));
  return `${pkg.site}/${h.digest('hex').slice(0, 12)}`;
}

/** A Wasm build in the site: the dev server serves it where the desktop does; a build copies it to <site>/<hash>/. */
function wasmPkg(pkg: WasmPkg, { emit }: { emit: boolean }): Plugin {
  const abs = path.join(repo, pkg.dir);
  let dir: string | null = null;
  let serving = false;
  return {
    name: `moga-wasm-pkg:${pkg.site}`,
    enforce: 'pre',
    configResolved(c) {
      serving = c.command === 'serve';
      dir = serving ? pkg.dir : pkgPath(pkg);
      if (!dir) c.logger.warn(`moga: ${pkg.dir} is not built, so this build ${pkg.missing}`);
    },
    resolveId(source) {
      if (source !== pkg.url) return null;
      return { id: `/${dir ?? pkg.dir}/${pkg.files[0]}`, external: true };
    },
    configureServer(s) {
      s.middlewares.use(`/${pkg.dir}`, (req, res, next) => {
        const f = path.join(abs, path.basename((req.url ?? '').split('?')[0]!));
        if (!fs.existsSync(f)) return next();
        res.setHeader('content-type', f.endsWith('.wasm') ? 'application/wasm' : 'text/javascript');
        fs.createReadStream(f).pipe(res);
      });
    },
    generateBundle() {
      if (!emit || serving || !dir) return;
      for (const f of pkg.files) this.emitFile({ type: 'asset', fileName: `${dir}/${f}`, source: fs.readFileSync(path.join(abs, f)) });
    },
  };
}

/** The three.js MOGA ships, in the site under its version: what an `<Html>` page that imports it is given
 * (runtime/page-files.ts), read only when a page does. Its modules only, with its licence beside them. */
function threeFiles(): Plugin {
  const three = path.join(repo, 'node_modules/three');
  const { version } = JSON.parse(fs.readFileSync(path.join(three, 'package.json'), 'utf8')) as { version: string };
  const at = `assets/three-${version}`;
  const kept = (f: string) => f === 'LICENSE' || /^build\/three\.(module|core|webgpu|tsl)\.js$/.test(f) || /^examples\/jsm\/.*\.(js|wasm)$/.test(f);
  return {
    name: 'moga-three-files',
    configureServer(s) {
      s.middlewares.use(`/${at}`, (req, res, next) => {
        const f = decodeURIComponent((req.url ?? '').split('?')[0]!).slice(1);
        if (f.includes('..') || !kept(f) || !fs.existsSync(path.join(three, f))) return next();
        res.setHeader('content-type', f.endsWith('.wasm') ? 'application/wasm' : 'text/javascript');
        res.setHeader('access-control-allow-origin', '*');
        fs.createReadStream(path.join(three, f)).pipe(res);
      });
    },
    generateBundle() {
      for (const f of fs.readdirSync(three, { recursive: true, encoding: 'utf8' }))
        if (kept(f.split(path.sep).join('/'))) this.emitFile({ type: 'asset', fileName: `${at}/${f}`, source: fs.readFileSync(path.join(three, f)) });
    },
  };
}

// The page is the Studio itself: studio/ packaged for the web by NSH (`pnpm web:studio` writes it to web/.studio/),
// with boot.ts started first so MOGA answers before the Studio asks.
// MOGA_WEB_STUDIO names another packaged Studio: the boot test (test/web-boot.test.ts) builds with a stand-in where nsh
// is not installed (CI)
const STUDIO = process.env.MOGA_WEB_STUDIO ? path.resolve(process.env.MOGA_WEB_STUDIO) : path.join(web, '.studio');
/**
 * What the page shows before the Studio starts (the browser fetching its wasm): the launch's first frame, the MOGA mark
 * on its tile in the middle, so the launch animation (studio/features/splash.tsx) takes over from it without a blank.
 */
/** The loading tile's words (studio/locales/web.yml `web.boot.*`, every language), for the page before the Studio. */
function bootWords(): string {
  const all = parseYaml(fs.readFileSync(path.join(repo, 'studio/locales/web.yml'), 'utf8')) as Record<string, unknown>;
  const words = Object.fromEntries(Object.entries(all).filter(([k]) => k.startsWith('web.boot.')));
  return JSON.stringify(words).replace(/</g, '\\u003c');
}

/** The loading tile's script (src/boot-tile.ts) as one module of its own, to inline in the page: built apart from the
 * page's other scripts, so nothing it shares with them (the languages) is split into a chunk it would have to load. */
async function tileScript(): Promise<string> {
  const built = (await build({
    configFile: false,
    logLevel: 'warn',
    tsconfig: TSCONFIG,
    build: { write: false, target: 'es2022', minify: true, rollupOptions: { input: path.join(web, 'src/boot-tile.ts') } },
  })) as { output: { type: string; code?: string }[] } | { output: { type: string; code?: string }[] }[];
  const chunks = [built]
    .flat()
    .flatMap((o) => o.output)
    .filter((c) => c.type === 'chunk');
  if (chunks.length !== 1) throw new Error('src/boot-tile.ts must build to one chunk');
  return chunks[0]!.code!;
}

function bootTile(script: string): string {
  const theme = JSON.parse(fs.readFileSync(path.join(repo, 'studio/theme.json'), 'utf8')) as { cssVars: Record<'light' | 'dark', Record<string, string>> };
  const pts = (JSON.parse(fs.readFileSync(path.join(repo, 'studio/art/m3e-shapes.json'), 'utf8')) as Record<string, number[]>)['soft-burst']!;
  // the splash's tile (112 px, corners a quarter of it) and its mark (63.9 % of the tile); the still soft-burst until
  // the script (src/boot-tile.ts) plays the indicator on it
  const T = 112,
    M = T * 0.639,
    o = (T - M) / 2;
  let d = '';
  for (let i = 0; i < pts.length; i += 2) d += `${i ? 'L' : 'M'}${(o + pts[i]! * M).toFixed(1)} ${(o + pts[i + 1]! * M).toFixed(1)}`;
  const vars = (t: 'light' | 'dark') =>
    `--boot-bg:${theme.cssVars[t].background};--boot-tile:${theme.cssVars[t]['primary-container']};--boot-mark:${theme.cssVars[t].primary};--boot-text:${theme.cssVars[t]['muted-foreground']};--boot-bad:${theme.cssVars[t].destructive}`;
  // under the tile, where the launch puts the wordmark: the step the start is on, how long it has waited, an error
  const log = `#moga-boot-log{position:absolute;left:16px;right:16px;top:calc(50% + ${T / 2 + 24}px);display:flex;flex-direction:column;align-items:center;gap:6px;text-align:center;font:14px/1.45 system-ui,-apple-system,sans-serif;color:var(--boot-text)}#moga-boot-log[data-failed]{color:var(--boot-bad)}#moga-boot-log p{margin:0;max-width:36em;overflow-wrap:anywhere}#moga-boot-actions{display:flex;flex-wrap:wrap;justify-content:center;gap:8px}#moga-boot-log button{margin-top:6px;font:inherit;color:var(--boot-mark);background:var(--boot-tile);border:0;border-radius:999px;padding:8px 18px;cursor:pointer}`;
  return `<style>#moga-boot{${vars('light')};position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;background:var(--boot-bg)}@media (prefers-color-scheme:dark){#moga-boot{${vars('dark')}}}#moga-boot svg{overflow:visible}${log}#status .spinner{display:none}</style><div id="moga-boot"><svg aria-hidden="true" width="${T}" height="${T}" viewBox="0 0 ${T} ${T}"><rect width="${T}" height="${T}" rx="${T / 4}" fill="var(--boot-tile)"/><path data-size="${M}" d="${d}Z" fill="var(--boot-mark)"/></svg><div id="moga-boot-log" role="status" aria-live="polite"><p id="moga-boot-step"></p><p id="moga-boot-wait"></p><div id="moga-boot-actions"><button id="moga-boot-reload" type="button" hidden></button><button id="moga-boot-home" type="button" hidden></button></div></div></div><script type="application/json" id="moga-boot-words">${bootWords()}</script><script type="module">${script.trim()}</script>`;
}

/** The window's ground in light and dark (studio/theme.json), for the browser's bar and the installed app's splash. */
function themeGround(): Record<'light' | 'dark', string> {
  const theme = JSON.parse(fs.readFileSync(path.join(repo, 'studio/theme.json'), 'utf8')) as { cssVars: Record<'light' | 'dark', Record<string, string>> };
  return {
    light: theme.cssVars.light.background!,
    dark: theme.cssVars.dark.background!,
  };
}

/**
 * The page installs as an app (Chrome's Install, Safari's and iPad Chrome's Add to Home Screen). NSH writes a manifest
 * with the packaged icons, which keep the macOS margin; this one uses the icon cropped to its tile (public/icon-*.png,
 * rendered from favicon.svg) and a maskable one whose tile colour fills the square, opens at the site's root, and
 * names the app as the page does. The id stays NSH's, so an app installed before keeps its place.
 */
function manifest(ground: Record<'light' | 'dark', string>) {
  return {
    id: 'app.moga.studio',
    name: 'MOGA',
    short_name: 'MOGA',
    description: '用对话指挥 Agent 做动效视频',
    lang: 'zh-CN',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: ground.light,
    theme_color: ground.light,
    icons: [
      {
        src: '/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icon-maskable-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}

/** What Safari on iPhone and iPad reads when the page is added to the Home Screen: open full screen, under this name. */
const HOME_SCREEN = [
  '<meta name="mobile-web-app-capable" content="yes">',
  '<meta name="apple-mobile-web-app-capable" content="yes">',
  '<meta name="apple-mobile-web-app-title" content="MOGA">',
  '<meta name="apple-mobile-web-app-status-bar-style" content="default">',
].join('\n');

/**
 * The packaged Studio's files carry their content's hash in their names (nsh.<hash>.wasm, app.<hash>.js,
 * facades/*.<hash>.js, browser.<hash>/): the browser keeps them a year and asks again for none of them, so a visit
 * after a deploy downloads only what changed and a repeat visit only the page. Cloudflare's `_headers` (public/_headers
 * has the rest) takes them one rule each, at most 100 rules in all.
 */
function immutable(dir: string): string {
  const rules = new Set<string>();
  for (const f of fs.readdirSync(dir, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!f.isFile() || /\.(br|gz)$/.test(f.name) || f.name === 'index.html') continue;
    const rel = path.relative(dir, path.join(f.parentPath, f.name)).split(path.sep).join('/');
    const top = rel.split('/')[0]!;
    // public/_headers keeps /assets/* a year already
    if (top === 'assets') continue;
    if (/^[^/]+\.[0-9a-f]{8,}$/.test(top) && rel.includes('/')) rules.add(`/${top}/*`);
    else if (/\.[0-9a-f]{8,}\.[a-z0-9]+$/.test(rel)) rules.add(`/${rel}`);
  }
  return [...rules]
    .sort()
    .map((r) => `\n${r}\n  Cache-Control: public, max-age=31536000, immutable\n`)
    .join('');
}

/**
 * The site's version: a hash of every file built into it (the page before its version goes in, the Studio's files, the
 * scripts), so it changes with whatever a deploy changes and not with a rebuild of the same code. The page carries it
 * (<meta name="moga-build">) and /version.json names the one the site serves now: an open tab or installed web app
 * that runs another offers to reload (studio/features/web-update.ts).
 */
function buildId(dir: string): string {
  const h = createHash('sha256');
  const files = fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => path.relative(dir, path.join(f.parentPath, f.name)).split(path.sep).join('/'))
    .filter((f) => f !== 'version.json')
    .sort();
  for (const f of files)
    h.update(f)
      .update('\0')
      .update(fs.readFileSync(path.join(dir, f)))
      .update('\0');
  return h.digest('hex').slice(0, 16);
}

function studioPage(): Plugin {
  let boot = '';
  let out = '';
  return {
    name: 'moga-studio-page',
    apply: 'build',
    configResolved(c) {
      out = path.resolve(c.root, c.build.outDir);
    },
    generateBundle(_o, bundle) {
      boot = Object.values(bundle).find((f) => f.type === 'chunk' && f.isEntry && f.name === 'boot')!.fileName;
    },
    async writeBundle() {
      const tile = await tileScript();
      const app = fs.existsSync(STUDIO) && fs.readdirSync(STUDIO).find((d) => fs.existsSync(path.join(STUDIO, d, 'index.html')));
      if (!app) throw new Error('no packaged Studio in web/.studio: run `pnpm web:studio` (needs nsh and its web component)');
      // Cloudflare compresses on its own: the packager's .br and .gz copies are left out
      fs.cpSync(path.join(STUDIO, app), out, {
        recursive: true,
        filter: (f) => !/\.(br|gz)$/.test(f),
      });
      const page = path.join(out, 'index.html');
      const html = fs.readFileSync(page, 'utf8');
      const start = /<script type="module" src="(nsh-start\.[0-9a-f]+\.js)"><\/script>/.exec(html);
      if (!start) throw new Error("the packaged Studio's page has no nsh-start script");
      fs.appendFileSync(path.join(out, '_headers'), immutable(path.join(STUDIO, app)));
      const ground = themeGround();
      fs.writeFileSync(path.join(out, 'manifest.webmanifest'), JSON.stringify(manifest(ground), null, 2));
      fs.writeFileSync(
        page,
        html
          .replace('<html lang="en">', '<html lang="zh-CN">')
          .replace(/<title>[^<]*<\/title>/, '<title>MOGA · 在浏览器里试用</title>')
          // the app icon cropped to its tile (public/): the packaged icons keep the macOS margin and show small in a tab
          .replace(
            /<link rel="icon"[^>]*>/,
            '<link rel="icon" type="image/svg+xml" href="/favicon.svg">\n<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png">',
          )
          .replace(/<link rel="apple-touch-icon"[^>]*>/, '<link rel="apple-touch-icon" href="/apple-touch-icon.png">')
          .replace(
            /<meta name="theme-color" content="[^"]*" media="\(prefers-color-scheme: (light|dark)\)">/g,
            (_m, t: 'light' | 'dark') => `<meta name="theme-color" content="${ground[t]}" media="(prefers-color-scheme: ${t})">`,
          )
          .replace('<link rel="manifest"', `${HOME_SCREEN}\n<link rel="manifest"`)
          .replace(/<body([^>]*)>/, (b) => `${b}\n${bootTile(tile)}`)
          .replace(start[0], `<script type="application/json" data-nsh-start="${start[1]}"></script>\n<script type="module" src="/${boot}"></script>`),
      );
      const build = buildId(out);
      fs.writeFileSync(
        page,
        fs.readFileSync(page, 'utf8').replace(/<head[^>]*>/, (h) => `${h}\n<meta name="moga-build" content="${build}">`),
      );
      fs.writeFileSync(path.join(out, 'version.json'), JSON.stringify({ build }));
    },
  };
}

// In dev and preview the relay runs the Worker's own code (worker.ts), so it is tested as it ships.
async function captureDev(req: Connect.IncomingMessage, res: import('node:http').ServerResponse) {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const { url } = JSON.parse(Buffer.concat(chunks).toString() || '{}') as {
    url?: string;
  };
  const { chromium } = await import('playwright');
  // behind a proxy (a cloud machine), the page goes through it as every other request here does
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
  const b = await chromium.launch(proxy ? { proxy: { server: proxy } } : {});
  try {
    const shots: Record<string, string> = {};
    let title = '';
    let style: unknown = null;
    for (const theme of ['light', 'dark'] as const) {
      const ctx = await b.newContext({
        viewport: { width: 1440, height: 900 },
        colorScheme: theme,
        ignoreHTTPSErrors: !!proxy,
      });
      const p = await ctx.newPage();
      await p.goto(String(url), { waitUntil: 'networkidle', timeout: 45_000 });
      await p.waitForTimeout(800);
      await p.evaluate(`(${hideConsent.toString()})()`);
      shots[theme] = (await p.screenshot()).toString('base64');
      if (theme === 'light') {
        shots.full = (await p.screenshot({ fullPage: true })).toString('base64');
        title = await p.title();
        style = await p.evaluate(`(${readSiteStyle.toString()})()`);
      }
      await ctx.close();
    }
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ url, title, style, shots }));
  } catch (e) {
    res.writeHead(502, { 'content-type': 'application/json' }).end(
      JSON.stringify({
        error: `could not open ${url}: ${(e as Error).message}`,
      }),
    );
  } finally {
    await b.close();
  }
}

function relayDev(): Plugin {
  const mount = (app: Connect.Server) => {
    app.use(async (req, res, next) => {
      // dev serves the service worker from src/; it still controls the whole site
      if (req.url?.startsWith('/src/sw.ts')) res.setHeader('service-worker-allowed', '/');
      // a site taken as a reference: Cloudflare's browsers in production (worker.ts), this machine's Chromium here
      if (req.url === '/capture' && req.method === 'POST') return void captureDev(req, res);
      if (!req.url?.startsWith('/relay/')) return next();
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const url = `http://${req.headers.host}${req.url}`;
      const headers = new Headers(Object.entries(req.headers).flatMap(([k, v]) => (typeof v === 'string' ? [[k, v] as [string, string]] : [])));
      const r = await relay(
        new Request(url, {
          method: req.method,
          headers,
          body: chunks.length ? Buffer.concat(chunks) : undefined,
        }),
      );
      res.writeHead(r.status, Object.fromEntries(r.headers));
      if (r.body) for await (const c of r.body as unknown as AsyncIterable<Uint8Array>) res.write(c);
      res.end();
    });
  };
  return {
    name: 'moga-relay-dev',
    configureServer(s) {
      mount(s.middlewares);
    },
    configurePreviewServer(s) {
      mount(s.middlewares);
    },
  };
}

/** Fails a UAT Vite build immediately if VITE_MOGA_HUB_URL is missing or points to production Hub. */
function uatHubGuard(): Plugin {
  return {
    name: 'moga-uat-hub-guard',
    buildStart() {
      if (process.env.VITE_MOGA_ENV || process.env.VITE_MOGA_HUB_URL) {
        resolveWebHubUrl({
          configuredHubUrl: process.env.VITE_MOGA_HUB_URL,
          appEnv: process.env.VITE_MOGA_ENV,
        });
      }
    },
  };
}

const engineDir = pkgPath(ENGINE_PKG);
const engineBuild = engineDir && {
  path: `/${engineDir}/moga_gpu_bg.wasm`,
  digest: createHash('sha256')
    .update(fs.readFileSync(path.join(repo, ENGINE_PKG.dir, 'moga_gpu_bg.wasm')))
    .digest('hex'),
};

export default defineConfig({
  root: web,
  tsconfig: TSCONFIG,
  base: '/',
  resolve: {
    alias: [
      { find: /^(node:)?fs$/, replacement: node('fs.ts') },
      { find: /^(node:)?crypto$/, replacement: node('crypto.ts') },
      { find: /^(node:)?async_hooks$/, replacement: node('async_hooks.ts') },
      {
        find: /^(node:)?(child_process|http|os|module|readline)$/,
        replacement: node('unavailable.ts'),
      },
      // the TSX reader's Wasm, loaded when a project's sync starts (ops/tsx-parse.ts imports it as ./format-load.ts)
      { find: /^\.\/format-load\.ts$/, replacement: node('format-load.ts') },
      { find: /^node:path$/, replacement: 'path-browserify' },
      { find: /^node:events$/, replacement: 'events' },
      { find: /^node:url$/, replacement: 'url' },
    ],
  },
  plugins: [
    uatHubGuard(),
    stagePage(),
    engineStagePage(),
    threeFiles(),
    prebuiltComponents(),
    prebuiltDeckStage(),
    relayDev(),
    wasmPkg(ENGINE_PKG, { emit: true }),
    wasmPkg(DENOISE_PKG, { emit: true }),
    tabModules(),
    nodePolyfills({
      // zlib: pngjs's sync read and write (ops/ink.ts trimStills, thumbs, placeholders) need it in the tab too
      include: ['buffer', 'process', 'events', 'util', 'stream', 'path', 'url', 'zlib'],
      globals: { Buffer: true, process: true, global: true },
    }),
    studioPage(),
  ],
  // Node's import.meta.dirname (ops/project.ts, ops/taste.ts, ops/projects.ts) is undefined in a browser; here it is the
  // module's folder in the site, as Node gives it on the desktop
  define: { 'import.meta.env.MOGA_ENGINE_BUILD': JSON.stringify(engineBuild), 'import.meta.dirname': 'new URL(".", import.meta.url).pathname' },
  server: { fs: { allow: [repo] } },
  // the Studio's preview frame has an opaque origin (NSH sandboxes web views): it loads the stage's files with CORS
  preview: {
    cors: { origin: '*' },
    headers: { 'access-control-allow-origin': '*' },
  },
  // the engine worker (src/engine-worker.ts) runs MOGA itself: it needs what the page's MOGA needs (the prebuilt
  // components, the tab's modules, Node's polyfills, the UAT guard)
  worker: {
    format: 'es',
    plugins: () => [
      uatHubGuard(),
      prebuiltComponents(),
      prebuiltDeckStage(),
      wasmPkg(ENGINE_PKG, { emit: false }),
      wasmPkg(DENOISE_PKG, { emit: false }),
      tabModules(),
      nodePolyfills({
        include: ['buffer', 'process', 'events', 'util', 'stream', 'path', 'url'],
        globals: { Buffer: true, process: true, global: true },
      }),
    ],
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    rollupOptions: {
      input: {
        boot: path.join(web, 'src/boot.ts'),

        stage: path.join(web, 'stage.html'),
        'engine-stage': path.join(web, 'engine-stage.html'),
        engine: path.join(web, 'engine.html'),
        sw: path.join(web, 'src/sw.ts'),
      },
      output: {
        entryFileNames: (c) => (c.name === 'sw' ? 'sw.js' : 'assets/[name]-[hash].js'),
      },
    },
  },
});
