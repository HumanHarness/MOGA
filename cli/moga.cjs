#!/usr/bin/env node
// MOGA CLI. Everything the editor can do, an agent can do from here, headless.
//   moga lint   <doc.json> [--render] [--json]
//   moga still  <doc.json> <t,t,...> [--out dir] [--theme dark]
//   moga sheet  <doc.json> [--out sheet.png] [--per-scene 4] [--theme dark]
//   moga render <doc.json> [--out out.mp4] [--workers 3] [--from s --to s]
//   moga ci     <doc.json> [--golden dir] [--update] [--out dir]
//   moga dev    <doc.json> [--port 8790]        (editor + save API)
const fs = require('fs'), path = require('path'), http = require('http'), { spawn, spawnSync } = require('child_process');
const MG = require('../core/core.js');
const ROOT = path.resolve(__dirname, '..');

const argv = process.argv.slice(2);
const cmd = argv[0];
const flags = {}; const pos = [];
for (let i = 1; i < argv.length; i++) { if (argv[i].startsWith('--')) { const k = argv[i].slice(2); flags[k] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true; } else pos.push(argv[i]); }
const docPath = pos[0] && path.resolve(pos[0]);
const tokensPath = path.resolve(flags.tokens || path.join(ROOT, 'tokens/tokens.json'));
const readJSON = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

// ------------------------------------------------------------------ static server (+ editor save API)
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.cjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.mp4': 'video/mp4' };
function serve(port = 0) {
  const docDir = path.dirname(docPath);
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/api/doc' && req.method === 'PUT') {
      let body = ''; req.on('data', d => (body += d)); req.on('end', () => {
        try { const d = JSON.parse(body); fs.writeFileSync(docPath, JSON.stringify(d, null, 2) + '\n'); res.writeHead(200).end('{"ok":true}'); }
        catch (e) { res.writeHead(400).end(String(e)); }
      }); return;
    }
    if (u.pathname === '/api/lint') { const c = MG.compile(readJSON(docPath), readJSON(tokensPath)); res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(MG.lintDoc(c))); return; }
    let f = u.pathname === '/doc/doc.json' ? docPath : u.pathname.startsWith('/doc/') ? path.join(docDir, u.pathname.slice(5)) : u.pathname === '/tokens.json' ? tokensPath : path.join(ROOT, u.pathname);
    if (u.pathname === '/') f = path.join(ROOT, 'editor/index.html');
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404).end('nf'); return; }
    res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(f).pipe(res);
  });
  return new Promise(r => srv.listen(port, '127.0.0.1', () => r(srv)));
}

async function withStage(fn, { theme } = {}) {
  const { chromium } = require('playwright');
  const srv = await serve(); const port = srv.address().port;
  const meta = readJSON(docPath).meta || {};
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: meta.width || 1920, height: meta.height || 1080 } });
  const errors = []; p.on('pageerror', e => errors.push(e.message));
  await p.goto(`http://127.0.0.1:${port}/runtime/stage.html?doc=/doc/${path.basename(docPath)}&tokens=/tokens.json${theme ? '&theme=' + theme : ''}`);
  await p.evaluate(() => window.ready);
  try { return await fn(p, errors); } finally { await b.close(); srv.close(); }
}

// key frames worth looking at: each scene's first settled moment, its last frame, and each seam
function keyTimes(c, perScene = 3) {
  const ts = [];
  for (const s of c.scenes) {
    const len = s.end - s.start;
    for (let i = 1; i <= perScene; i++) ts.push(+(s.start + len * i / (perScene + 0.0001) - (i === perScene ? 1 / c.meta.fps : 0)).toFixed(3));
  }
  return [...new Set(ts)].sort((a, b) => a - b);
}

async function lint() {
  const c = MG.compile(readJSON(docPath), readJSON(tokensPath));
  let issues = MG.lintDoc(c);
  if (flags.render) {
    const ts = [];
    for (const s of c.scenes) { ts.push(+(s.end - 0.04).toFixed(3)); ts.push(+((s.start + s.end) / 2).toFixed(3)); }
    for (const theme of ['light', 'dark']) {
      const r = await withStage(async (p, errors) => {
        const out = [];
        for (const t of ts) out.push(...(await p.evaluate(t => window.MOGA.inspect(t), t)));
        errors.forEach(m => out.push({ rule: 'runtime/error', severity: 'error', message: m }));
        return out;
      }, { theme });
      const seen = new Set(issues.map(i => i.rule + i.scene + i.layer));
      for (const i of r) { const k = i.rule + i.scene + i.layer; if (!seen.has(k)) { seen.add(k); issues.push({ ...i, theme }); } }
    }
  }
  if (flags.json) console.log(JSON.stringify(issues, null, 2));
  else {
    if (!issues.length) console.log('✓ no lint issues');
    for (const i of issues) console.log(`${i.severity.padEnd(5)} ${i.rule.padEnd(20)} ${[i.scene, i.layer].filter(Boolean).join('/')}${i.t != null ? ' @' + i.t + 's' : ''}${i.theme ? ' [' + i.theme + ']' : ''}  ${i.message}\n      fix: ${i.fix}`);
  }
  return issues;
}

async function stills(times, outDir, theme) {
  fs.mkdirSync(outDir, { recursive: true });
  return withStage(async (p) => {
    const files = [];
    for (const t of times) {
      await p.evaluate(t => window.renderFrame(t), t);
      const f = path.join(outDir, `t${t.toFixed(3).padStart(8, '0')}${theme ? '-' + theme : ''}.png`);
      await p.screenshot({ path: f }); files.push({ t, file: f });
    }
    return files;
  }, { theme });
}

function sheet(files, out, cols = 4) {
  // label each tile with its time, then tile with ffmpeg
  const list = files.map(f => f.file);
  const rows = Math.ceil(list.length / cols);
  const inputs = list.flatMap(f => ['-i', f]);
  const filt = list.map((_, i) => `[${i}:v]scale=480:-1,drawtext=text='${files[i].t.toFixed(2)}s':x=10:y=10:fontsize=22:fontcolor=white:box=1:boxcolor=black@0.55:boxborderw=6[v${i}]`).join(';');
  const pad = rows * cols - list.length;
  const padIn = pad ? `;${Array.from({ length: pad }, (_, i) => `color=c=gray:s=480x270:d=1[p${i}]`).join(';')}` : '';
  const all = list.map((_, i) => `[v${i}]`).join('') + Array.from({ length: pad }, (_, i) => `[p${i}]`).join('');
  const r = spawnSync('ffmpeg', ['-y', '-v', 'error', ...inputs, '-filter_complex', `${filt}${padIn};${all}xstack=inputs=${rows * cols}:layout=${Array.from({ length: rows * cols }, (_, i) => `${(i % cols) * 480}_${Math.floor(i / cols) * 270}`).join('|')}:fill=gray`, '-frames:v', '1', out]);
  if (r.status) throw new Error(r.stderr.toString());
  return out;
}

async function render() {
  const c = MG.compile(readJSON(docPath), readJSON(tokensPath));
  const fps = c.meta.fps, total = MG.duration(c);
  const from = +(flags.from || 0), to = +(flags.to || total);
  const workers = +(flags.workers || 2);
  const out = path.resolve(flags.out || 'out.mp4');
  const n0 = Math.round(from * fps), n1 = Math.round(to * fps), per = Math.ceil((n1 - n0) / workers);
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'moga-'));
  const t0 = Date.now();
  await Promise.all(Array.from({ length: workers }, (_, w) => withStage(async (p) => {
    const a = n0 + w * per, b = Math.min(n1, a + per), part = path.join(tmp, `part${w}.mp4`);
    const ff = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', part]);
    for (let i = a; i < b; i++) {
      await p.evaluate(t => window.renderFrame(t), i / fps);
      const buf = await p.screenshot({ type: 'jpeg', quality: 95 });
      if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
    }
    ff.stdin.end(); await new Promise(r => ff.on('close', r));
  }, { theme: flags.theme })));
  fs.writeFileSync(path.join(tmp, 'list.txt'), Array.from({ length: workers }, (_, w) => `file 'part${w}.mp4'`).join('\n'));
  spawnSync('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', path.join(tmp, 'list.txt'), '-c', 'copy', out]);
  console.log(`rendered ${n1 - n0} frames in ${((Date.now() - t0) / 1000).toFixed(1)}s → ${out}`);
}

async function ci() {
  const outDir = path.resolve(flags.out || 'moga-ci');
  const golden = path.resolve(flags.golden || path.join(path.dirname(docPath), 'golden'));
  fs.mkdirSync(outDir, { recursive: true });
  flags.render = true; flags.json = false;
  console.log('— lint (data + render, light + dark)');
  const issues = await lint();
  const c = MG.compile(readJSON(docPath), readJSON(tokensPath));
  const times = keyTimes(c, 2);
  console.log('— stills + visual diff vs golden');
  const { PNG } = require('pngjs'), pixelmatch = require('pixelmatch');
  const diffs = [];
  const shots = [];
  for (const theme of ['light', 'dark']) {
    const files = await stills(times, path.join(outDir, 'frames'), theme);
    shots.push(...files.map(f => ({ ...f, theme })));
    for (const f of files) {
      const g = path.join(golden, path.basename(f.file));
      if (flags.update || !fs.existsSync(g)) { fs.mkdirSync(golden, { recursive: true }); fs.copyFileSync(f.file, g); continue; }
      const A = PNG.sync.read(fs.readFileSync(g)), B = PNG.sync.read(fs.readFileSync(f.file));
      const D = new PNG({ width: A.width, height: A.height });
      const n = pixelmatch(A.data, B.data, D.data, A.width, A.height, { threshold: 0.1 });
      const ratio = n / (A.width * A.height);
      if (ratio > 0.001) { const df = path.join(outDir, 'diff-' + path.basename(f.file)); fs.writeFileSync(df, PNG.sync.write(D)); diffs.push({ t: f.t, theme, ratio: +ratio.toFixed(4), diff: df }); }
    }
    sheet(files, path.join(outDir, `sheet-${theme}.png`), 4);
  }
  const errors = issues.filter(i => i.severity === 'error');
  const report = { doc: path.relative(process.cwd(), docPath), duration: MG.duration(c), lint: issues, visualDiffs: diffs, verdict: errors.length || diffs.length ? 'fail' : 'pass', review: { status: 'pending-human', notes: readJSON(docPath).notes || [] } };
  fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
  console.log(diffs.length ? diffs.map(d => `diff  ${d.theme} @${d.t}s ${(d.ratio * 100).toFixed(2)}% → ${d.diff}`).join('\n') : '✓ frames match golden');
  console.log(`verdict: ${report.verdict.toUpperCase()}  (${errors.length} lint errors, ${issues.length - errors.length} warnings, ${diffs.length} visual diffs)  → ${path.join(outDir, 'report.json')}`);
  process.exitCode = report.verdict === 'pass' ? 0 : 1;
}

async function dev() {
  const port = +(flags.port || 8790);
  await serve(port);
  console.log(`MOGA editor → http://127.0.0.1:${port}/  (editing ${docPath})`);
}

(async () => {
  if (!cmd || !docPath) { console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(1, 9).map(l => l.replace(/^\/\/ ?/, '')).join('\n')); return; }
  if (cmd === 'lint') { const i = await lint(); process.exitCode = i.some(x => x.severity === 'error') ? 1 : 0; }
  else if (cmd === 'still') { const ts = (pos[1] || '0').split(',').map(Number); const f = await stills(ts, path.resolve(flags.out || 'stills'), flags.theme); f.forEach(x => console.log(x.file)); }
  else if (cmd === 'sheet') { const c = MG.compile(readJSON(docPath), readJSON(tokensPath)); const f = await stills(keyTimes(c, +(flags['per-scene'] || 3)), path.resolve('.moga-tmp'), flags.theme); console.log(sheet(f, path.resolve(flags.out || 'sheet.png'), 4)); }
  else if (cmd === 'render') await render();
  else if (cmd === 'ci') await ci();
  else if (cmd === 'dev') await dev();
  else console.error('unknown command ' + cmd);
})().catch(e => { console.error(e); process.exit(2); });
