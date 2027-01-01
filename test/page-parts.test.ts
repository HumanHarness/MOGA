// What a page draws in a place, asked of the page where the browser draws pages itself (runtime/engine-pages.ts `parts`,
// engine/src/outside/pick.js): HTML and SVG by their elements, three.js by its objects, a canvas by the lines that drew.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { test } from './slow-test.ts';
import { drawerScript } from './page-drawer.ts';
import { launchChromium } from './web-chromium.ts';
import type { PagePart } from '../core/page-parts.ts';

declare const pageDrawer: typeof import('../runtime/engine-pages.ts').pageDrawer;
const REPO = path.join(import.meta.dirname, '..');
const read = (f: string) => fs.readFileSync(path.join(REPO, 'engine/src/outside', f), 'utf8');
const scripts = `${read('shim.js')}\n${read('pick.js')}\n//# sourceURL=moga:pick\n`;

const files: Record<string, string> = {
  'pages/card.html': `<!doctype html><style>body{margin:0}.card{position:absolute;left:40px;top:40px;width:200px;height:120px;background:#246}</style>
<div class="card" id="db"><h1 style="margin:0;color:#fff">数据库</h1></div>
<div class="card" style="left:300px"><p style="margin:0">服务器</p></div>
<div style="position:absolute;inset:0;background:#0001;pointer-events:none" id="veil"></div>
<svg style="position:absolute;left:0;top:200px" width="300" height="100"><g id="dot"><circle cx="50" cy="50" r="40" fill="red"/><text x="40" y="55">9</text></g></svg>`,
  'pages/draws.html': `<!doctype html><body style="margin:0"><canvas id="c" width="640" height="360"></canvas><script>
const x = c.getContext('2d');
function card(X, text) {
  x.fillStyle = '#3566d6';
  x.beginPath(); x.roundRect(X, 100, 120, 80, 10); x.fill();
  x.fillStyle = '#fff'; x.fillText(text, X + 20, 140);
}
function draw() {
  x.fillStyle = '#123'; x.fillRect(0, 0, 640, 360);
  card(40, 'browser');
  card(260, 'server');
  for (let i = 0; i < 5; i++) { x.fillStyle = '#fff'; x.fillRect(20 + i * 100, 300, 10, 10); }
  requestAnimationFrame(draw);
}
draw();
</script>`,
  'pages/scene.html': `<!doctype html><body style="margin:0"><script type="module">
import * as THREE from 'three';
const r = new THREE.WebGLRenderer(); r.setSize(640, 360); document.body.append(r.domElement);
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(45, 640 / 360, 0.1, 100); cam.position.z = 10;
const sky = new THREE.Mesh(new THREE.SphereGeometry(50), new THREE.MeshBasicMaterial({ side: THREE.BackSide })); scene.add(sky);
const ball = new THREE.Mesh(new THREE.SphereGeometry(1), new THREE.MeshBasicMaterial({ color: 0xff0000 })); ball.name = 'ball'; scene.add(ball);
const box = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()); box.position.x = -4; scene.add(box);
let drawn = 0;
sky.onBeforeRender = () => { count.textContent = 'drawn ' + ++drawn; };
window.moga.onFrame((t) => { ball.position.x = t * 4; r.render(scene, cam); });
</script><p id="count" style="position:absolute;left:0;top:0;margin:0"></p>`,
};

test('a page says what it draws in a place, by element, object or line of code', { timeout: 90_000 }, async (t) => {
  const types: Record<string, string> = { html: 'text/html', js: 'text/javascript' };
  const server = http.createServer((q, s) => {
    const u = decodeURIComponent(q.url!);
    const three = /^\/assets\/three-[\d.]+\/(.+)$/.exec(u)?.[1];
    const body =
      u === '/' ? '<!doctype html><body>' : three ? fs.readFileSync(path.join(REPO, 'node_modules/three', three)) : files[u.replace('/project/', '')];
    if (body === undefined) return void s.writeHead(404).end();
    s.setHeader('content-type', u === '/' ? 'text/html' : (types[u.split('.').pop()!] ?? 'application/octet-stream')).end(body);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const browser = await launchChromium();
  t.after(async () => {
    await browser.close();
    server.closeAllConnections();
    server.close();
  });
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${(server.address() as { port: number }).port}/`);
  await page.addScriptTag({ content: await drawerScript() });
  const ask = async (src: string, frame: number, areas: [number, number, number, number][]) =>
    (await page.evaluate(
      async ({ src, frame, areas, scripts }) => {
        const d = pageDrawer((s) => new URL('project/' + s, document.baseURI).href, scripts, undefined, {
          picks: true,
          three: new URL('assets/three-0.187.0/', document.baseURI).href,
        });
        const w = { key: 'a', src, t: frame / 30, frame, fps: 30, css: [640, 360] as [number, number], scale: 1, width: 640, height: 360, owed: true };
        try {
          const out = [];
          for (const area of areas) out.push(JSON.parse(await d.parts({ ...w, area }, 20_000)).parts);
          return out;
        } finally {
          d.dispose();
        }
      },
      { src, frame, areas, scripts },
    )) as (Omit<PagePart, 'box'> & { box: number[] })[][];
  // one that nobody waits for any more does not hold up the next, however far its frame is
  const after = await page.evaluate(
    async ({ scripts }) => {
      const d = pageDrawer((s) => new URL('project/' + s, document.baseURI).href, scripts, undefined, { picks: true });
      const w = { key: 'a', src: 'pages/draws.html', fps: 30, css: [640, 360] as [number, number], scale: 1, width: 640, height: 360, owed: true };
      const area: [number, number, number, number] = [250, 90, 140, 100];
      const left = new AbortController();
      const far = d.parts({ ...w, t: 30_000, frame: 900_000, area }, 60_000, left.signal).then(
        () => 'answered',
        () => 'left',
      );
      await new Promise((r) => setTimeout(r, 1000));
      left.abort();
      try {
        const next = JSON.parse(await d.parts({ ...w, t: 1, frame: 30, area }, 20_000)).parts.length as number;
        return [await far, next];
      } finally {
        d.dispose();
      }
    },
    { scripts },
  );
  assert.deepEqual(after, ['left', 1]);
  const names = (parts: { name: string }[]) => parts.map((p) => p.name);

  const [card, word, both, circle] = await ask('pages/card.html', 3, [
    [30, 30, 230, 140],
    [60, 55, 0, 0],
    [30, 30, 500, 140],
    [5, 205, 90, 90],
  ]);
  assert.deepEqual(names(card!), ['div#db'], 'the card held whole, not each thing in it');
  assert.equal(card![0]!.text, '数据库');
  assert.deepEqual(names(word!), ['h1'], 'under a point, the element in front, past a veil over everything');
  assert.equal(both!.length, 2);
  assert.deepEqual(names(circle!), ['g#dot']);

  const [server_, dots, ground] = await ask('pages/draws.html', 40, [
    [250, 90, 140, 100],
    [10, 290, 240, 30],
    [600, 30, 0, 0],
  ]);
  assert.deepEqual(ground, [], 'on the background alone a point is on no part: that is the page itself');
  assert.equal(server_!.length, 1);
  assert.equal(server_![0]!.text, 'server', 'a card and its words are one thing');
  assert.deepEqual(server_![0]!.at!.slice(0, 1), ['draws.html:11 draw'], 'the line that asked for this card, not the helper that draws every card');
  assert.deepEqual(dots![0]!.draws, [3, 5]);

  const [ball, far] = await ask('pages/scene.html', 15, [
    [320 + 2 * 43, 180, 0, 0],
    [320, 100, 180, 160],
  ]);
  for (const parts of [ball!, far!]) assert.deepEqual(names(parts), ['scene > "ball"'], 'where it is at that frame, and not the sky around it');
  assert.match(ball![0]!.at![0]!, /^scene\.html:6/);
  const [count] = await ask('pages/scene.html', 300, [[5, 5, 0, 0]]);
  const drawn = Number(/\d+/.exec(count![0]!.text!)![0]);
  assert.ok(drawn < 10, `the frames between are stepped through and not drawn: ${drawn} of 300 were`);
});
