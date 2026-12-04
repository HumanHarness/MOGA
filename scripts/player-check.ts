// Proves @moga/player draws what MOGA renders (docs/motion-spec.md): the motion pack's title card, played by the built
// player (packages/player/dist) with its theme preset in a plain page, against `still` of the same frames from the
// motion example, light and dark, pixel for pixel.
//   node scripts/player-check.ts [--out <dir>]      exits 1 when a frame differs; --out keeps the shots and diffs
// Needs Playwright's Chromium (as rendering does). Run it after changing packages/player, runtime/runtime.ts
// componentCtx or core's eases.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import * as esbuild from 'esbuild';
import { chromium } from 'playwright';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

const REPO = path.resolve(import.meta.dirname, '..');
const at = process.argv.indexOf('--out');
const out = at > 0 ? path.resolve(process.argv[at + 1]) : fs.mkdtempSync(path.join(os.tmpdir(), 'moga-player-check-'));
fs.mkdirSync(out, { recursive: true });
const TIMES = [0.3, 0.8, 1.5, 2.5, 4.7];
const PROPS = {
  kicker: 'CHAPTER ONE',
  title: 'Make it move',
  subtitle: 'Six motion components, one element each',
};

// MOGA's frames: the motion example's opening is the title card alone over the whole frame for 5 s
const project = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-player-check-project-'));
fs.cpSync(path.join(REPO, 'examples/motion'), project, {
  recursive: true,
  filter: (s) => !s.includes(`${path.sep}out`),
});
const moga: Record<string, string> = {};
// one still a process: frames a warm stage page draws one after another come out a few hundred pixels apart from the
// same frames drawn by a fresh one (antialiasing of the push-in), and a fresh page is what a seek is compared with
for (const theme of ['light', 'dark'] as const)
  for (const t of TIMES) {
    const said = execFileSync(process.execPath, [path.join(REPO, 'cli/moga.ts'), 'still', 'showcase', '--t', String(t), '--theme', theme, '--json'], {
      cwd: project,
      encoding: 'utf8',
    });
    const [shot] = JSON.parse(said) as { file: string }[];
    moga[`${theme}-${t}`] = path.resolve(project, shot.file);
  }

// the same component in a plain page, as a registry item installs it: its source, the built player, the preset
const entry = `import { defineMotion } from ${JSON.stringify(path.join(REPO, 'packages/player/dist/player.js'))};
import preset from ${JSON.stringify(path.join(REPO, 'packages/player/dist/theme.js'))};
import Component from ${JSON.stringify(path.join(REPO, 'examples/motion/components/title-card/component.ts'))};
import schema from ${JSON.stringify(path.join(REPO, 'examples/motion/components/title-card/schema.json'))};
const q = new URLSearchParams(location.search);
const p = defineMotion('title-card', Component, schema).mount(document.getElementById('stage'), { preset, duration: 5, theme: q.get('theme'), props: ${JSON.stringify(PROPS)} });
p.seek(Number(q.get('t')));`;
const js = (
  await esbuild.build({
    stdin: { contents: entry, resolveDir: REPO, loader: 'js' },
    bundle: true,
    format: 'esm',
    write: false,
  })
).outputFiles[0].text;
// the face MOGA renders with (runtime/m3e.css), so the type matches; a project loads Google Sans Flex its own way
const fonts = (fs.readFileSync(path.join(REPO, 'runtime/m3e.css'), 'utf8').match(/@font-face\s*{[^}]*}/g) ?? []).join('\n');
const page = `<!doctype html><html><head><meta charset="utf-8"><style>${fonts}
*{box-sizing:border-box;margin:0;padding:0}html,body{overflow:hidden}
#stage{position:absolute;left:0;top:0;width:1920px;height:1080px;overflow:hidden;background:var(--md-sys-color-surface);-webkit-font-smoothing:antialiased}</style>
</head><body><div id="stage"></div><script type="module" src="/page.js"></script></body></html>`;
const server = http.createServer((req, res) => {
  const js_ = req.url?.startsWith('/page.js');
  res.writeHead(200, { 'content-type': js_ ? 'text/javascript' : 'text/html' }).end(js_ ? js : page);
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const port = (server.address() as { port: number }).port;

const browser = await chromium.launch();
const tab = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const errors: string[] = [];
tab.on('pageerror', (e) => errors.push(e.message));
let differ = 0;
for (const theme of ['light', 'dark'])
  for (const t of TIMES) {
    await tab.goto(`http://127.0.0.1:${port}/?t=${t}&theme=${theme}`);
    // the fonts in, then two frames so the page has painted with them
    await tab.evaluate(() => document.fonts.ready.then(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))));
    const shot = path.join(out, `player-${theme}-${t}.png`);
    await tab.screenshot({ path: shot });
    const a = PNG.sync.read(fs.readFileSync(shot));
    const b = PNG.sync.read(fs.readFileSync(moga[`${theme}-${t}`]));
    const diff = new PNG({ width: a.width, height: a.height });
    const n = pixelmatch(a.data, b.data, diff.data, a.width, a.height, {
      threshold: 0.1,
    });
    fs.copyFileSync(moga[`${theme}-${t}`], path.join(out, `moga-${theme}-${t}.png`));
    if (n) fs.writeFileSync(path.join(out, `diff-${theme}-${t}.png`), PNG.sync.write(diff));
    console.log(`${theme} ${t}s: ${n} px differ`);
    differ += n;
  }
await browser.close();
server.close();
if (errors.length) console.error(`page errors: ${errors.join('; ')}`);
console.log(`shots in ${out}`);
process.exit(differ || errors.length ? 1 : 0);
