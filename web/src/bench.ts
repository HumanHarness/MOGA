// PROTOTYPE (throwaway): how MOGA's stage plays and exports on this device (a phone's browser engine first). Boots MOGA
// in the page as the web Studio does (the sample project, the service worker serving its media), then:
//   preview  the composition playing on a visible stage at the screen's width, its frames timed in the stage itself
//   seek     painting single frames out of order (what dragging the playhead costs)
//   capture  a frame pictured (snapdom) at the export's size, the part of an export that is not encoding
//   export   a stretch encoded to MP4 at 720p and 1080p (WebCodecs, web/src/export.ts), as the web Studio exports
// Query: ?c=<composition> (default moga-promo), ?secs=<export stretch> (default 4), ?play=<seconds> (default 8).
// Results show on the page, in document.title (BENCH DONE / BENCH FAILED) and as JSON in #json.
import { start, context, contextOf, registry } from './moga.ts';
import { server } from './serve.ts';
import { flush, PROJECT } from './store.ts';
import { exportVideo } from './export.ts';
import { StagePage, STAGE_URL, stagePayload } from './stage.ts';

const q = new URLSearchParams(location.search);
const C = q.get('c') || 'moga-promo';
const SECS = +(q.get('secs') || 4);
const PLAY = +(q.get('play') || 8);

type Row = { name: string; value: string; note?: string };
const rows: Row[] = [];
const result: Record<string, unknown> = { composition: C, ua: navigator.userAgent, dpr: devicePixelRatio, screen: `${screen.width}x${screen.height}` };
const out = document.getElementById('rows')!;
const status = document.getElementById('status')!;
const say = (s: string) => {
  status.textContent = s;
};
function add(name: string, value: string, note = '') {
  rows.push({ name, value, note });
  const tr = document.createElement('tr');
  for (const v of [name, value, note]) {
    const td = document.createElement('td');
    td.textContent = v;
    tr.appendChild(td);
  }
  out.appendChild(tr);
}
const ms = (n: number) => `${n.toFixed(1)} ms`;
const pct = (a: number[], p: number) => {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor((s.length * p) / 100))] ?? 0;
};
const sleep = (n: number) => new Promise((r) => setTimeout(r, n));
const memory = () => (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;

async function preview() {
  const project = context().project;
  const payload = stagePayload(project, { composition: C });
  // the stage on screen, the width of the page, as the phone's preview shows it
  const box = document.getElementById('stage')!;
  const frame = document.createElement('iframe');
  frame.src = STAGE_URL;
  Object.assign(frame.style, { width: '100%', height: '100%', border: '0', display: 'block' });
  const loaded = new Promise<void>((ok) => frame.addEventListener('load', () => ok(), { once: true }));
  box.appendChild(frame);
  await loaded;
  const win = frame.contentWindow! as Window & { renderFrameIndex(n: number): void; mogaSettled(): Promise<void> };
  const t0 = performance.now();
  const meta = await new Promise<{ duration: number; fps: number; width: number; height: number }>((ok, fail) => {
    const t = setTimeout(() => fail(new Error('stage did not load in 30 s')), 30000);
    const on = (e: MessageEvent) => {
      if (e.source !== win || typeof e.data !== 'string') return;
      const m = JSON.parse(e.data);
      if (m.type !== 'loaded') return;
      clearTimeout(t);
      removeEventListener('message', on);
      ok(m);
    };
    addEventListener('message', on);
    win.postMessage(JSON.stringify({ type: 'load', ...payload, seq: 1 }), '*');
  });
  const loadMs = performance.now() - t0;
  result.meta = meta;
  result.stageLoadMs = loadMs;
  add('合成', `${C} · ${meta.width}×${meta.height} @${meta.fps} · ${meta.duration.toFixed(1)} s`);
  add('舞台加载', ms(loadMs), '文档交给舞台到画出第一帧');
  await sleep(1000);

  // playing: every animation frame the stage page gets, timed inside it
  const deltas: number[] = [];
  let last = 0;
  let on = true;
  // the frames the stage really painted while playing (each answers { type: 'time' })
  const painted: number[] = [];
  const hear = (e: MessageEvent) => {
    if (e.source !== win || typeof e.data !== 'string') return;
    const m = JSON.parse(e.data);
    if (m.type === 'time') painted.push(performance.now());
  };
  addEventListener('message', hear);
  const tick = (now: number) => {
    if (last) deltas.push(now - last);
    last = now;
    if (on) win.requestAnimationFrame(tick);
  };
  win.requestAnimationFrame(tick);
  win.postMessage(JSON.stringify({ type: 'play', t: 0 }), '*');
  await sleep(PLAY * 1000);
  on = false;
  win.postMessage(JSON.stringify({ type: 'pause' }), '*');
  removeEventListener('message', hear);
  const gaps = painted.slice(1).map((t, i) => t - painted[i]!);
  const span = painted.length > 1 ? painted.at(-1)! - painted[0]! : 0;
  result.painted = {
    frames: painted.length,
    fps: span ? ((painted.length - 1) * 1000) / span : 0,
    p95: pct(gaps, 95),
    max: gaps.length ? Math.max(...gaps) : 0,
    startMs: painted.length ? painted[0]! - (performance.now() - PLAY * 1000) : null,
  };
  add(
    '实际画出的帧',
    painted.length ? `${(result.painted as { fps: number }).fps.toFixed(1)} fps` : '0（没有开始播放）',
    painted.length ? `合成是 ${meta.fps} fps；画帧间隔 p95 ${pct(gaps, 95).toFixed(0)} ms，最长 ${(gaps.length ? Math.max(...gaps) : 0).toFixed(0)} ms` : '',
  );
  const avg = deltas.reduce((a, b) => a + b, 0) / Math.max(1, deltas.length);
  // the display's own interval: the shortest steady gap (60 Hz, or 120 Hz on ProMotion)
  const vsync = pct(deltas, 10);
  const dropped = deltas.filter((d) => d > vsync * 1.5).length;
  result.play = {
    frames: deltas.length,
    fps: 1000 / avg,
    p50: pct(deltas, 50),
    p95: pct(deltas, 95),
    p99: pct(deltas, 99),
    max: Math.max(...deltas),
    vsync,
    dropped,
  };
  add('页面刷新', `${(1000 / avg).toFixed(1)} fps`, `${PLAY} 秒，屏幕刷新约 ${(1000 / vsync).toFixed(0)} Hz（主线程是否被卡住）`);
  add(
    '帧间隔 p50 / p95 / p99',
    `${pct(deltas, 50).toFixed(1)} / ${pct(deltas, 95).toFixed(1)} / ${pct(deltas, 99).toFixed(1)} ms`,
    `最长 ${Math.max(...deltas).toFixed(0)} ms`,
  );
  add('掉帧', `${dropped} / ${deltas.length}`, `间隔超过 1.5 个刷新周期 (${((dropped / Math.max(1, deltas.length)) * 100).toFixed(1)}%)`);

  // seeking: a frame painted out of order, as when the playhead is dragged
  const total = Math.floor(meta.duration * meta.fps);
  const seeks: number[] = [];
  for (let i = 0; i < 30; i++) {
    const n = Math.floor((((i * 7919) % 97) / 97) * total);
    const s = performance.now();
    win.renderFrameIndex(n);
    // the paint itself happens on the next frame
    await new Promise((r) => win.requestAnimationFrame(() => r(null)));
    seeks.push(performance.now() - s);
  }
  result.seek = { p50: pct(seeks, 50), p95: pct(seeks, 95), max: Math.max(...seeks) };
  add('拖动跳帧', `p50 ${pct(seeks, 50).toFixed(1)} ms · p95 ${pct(seeks, 95).toFixed(1)} ms`, '跳到任意一帧到画出来');
  frame.remove();
}

async function profile(label = '', opts?: object) {
  const project = context().project;
  const page = await StagePage.open(project, { composition: C });
  const w = page.window;
  if (opts) (w as unknown as { snapOpts?: object }).snapOpts = opts;
  const parts = { paint: [] as number[], settle: [] as number[], snap: [] as number[] };
  for (let i = 0; i < 14; i++) {
    const n = Math.floor((i / 14) * page.meta.duration * page.meta.fps);
    let s = performance.now();
    w.renderFrameIndex(n);
    parts.paint.push(performance.now() - s);
    s = performance.now();
    await w.mogaSettled();
    parts.settle.push(performance.now() - s);
    s = performance.now();
    await w.mogaCapture(720 / page.meta.height);
    parts.snap.push(performance.now() - s);
  }
  // one frame mid-film, kept for comparing how each way draws it
  for (const at of [0.08, 0.3, 0.55, 0.8]) {
    w.renderFrameIndex(Math.floor(at * page.meta.duration * page.meta.fps));
    await w.mogaSettled();
    const pic = await w.mogaCapture(720 / page.meta.height);
    ((window as unknown as { shots: Record<string, string> }).shots ??= {})[`${label || 'default'}@${at}`] = pic.toDataURL('image/png');
  }
  await page.close();
  const m = (a: number[]) => pct(a.slice(2), 50);
  ((result.profile ??= {}) as Record<string, unknown>)[label || 'default'] = { paint: m(parts.paint), settle: m(parts.settle), snap: m(parts.snap) };
  add(
    `一帧拆开 720p ${label}`,
    `画 ${m(parts.paint).toFixed(0)} · 等 ${m(parts.settle).toFixed(0)} · 截 ${m(parts.snap).toFixed(0)} ms`,
    'renderFrameIndex / mogaSettled / snapdom',
  );
}

async function capture() {
  const project = context().project;
  for (const height of [720, 1080] as const) {
    const page = await StagePage.open(project, { composition: C });
    const scale = Math.min(1, height / page.meta.height);
    const times: number[] = [];
    for (let i = 0; i < 12; i++) {
      const s = performance.now();
      await page.capture(Math.floor((i / 12) * page.meta.duration * page.meta.fps), scale);
      times.push(performance.now() - s);
    }
    await page.close();
    const warm = times.slice(2);
    (result.capture ??= {} as Record<string, unknown>) &&
      ((result.capture as Record<string, unknown>)[height] = { p50: pct(warm, 50), p95: pct(warm, 95), first: times[0] });
    add(`截帧 ${height}p`, `p50 ${pct(warm, 50).toFixed(0)} ms / 帧`, `第一帧 ${times[0]!.toFixed(0)} ms（snapdom：DOM → 图）`);
  }
}

async function exports() {
  const project = context().project;
  for (const height of [720, 1080] as const) {
    let frames = 0;
    const s = performance.now();
    try {
      const fps = (result.meta as { fps: number }).fps;
      const r = await exportVideo(
        project,
        { composition: C },
        { height, range: { fromFrame: 0, toFrame: Math.round(SECS * fps) }, onProgress: (d) => (frames = d) },
      );
      const took = performance.now() - s;
      (result.export ??= {} as Record<string, unknown>) &&
        ((result.export as Record<string, unknown>)[height] = { ms: took, frames: r.frames, bytes: r.blob.size, ext: r.ext, w: r.width, h: r.height });
      add(
        `导出 ${height}p · ${SECS} 秒`,
        `${(took / 1000).toFixed(1)} s`,
        `${r.frames} 帧，${(took / r.frames).toFixed(0)} ms/帧，片长的 ${(took / 1000 / SECS).toFixed(1)} 倍 · ${r.ext} ${(r.blob.size / 1e6).toFixed(1)} MB`,
      );
    } catch (e) {
      add(`导出 ${height}p`, '失败', `${(e as Error).message} (到第 ${frames} 帧)`);
      (result.export ??= {} as Record<string, unknown>) &&
        ((result.export as Record<string, unknown>)[height] = { error: String((e as Error).message), frames });
    }
  }
}

async function run() {
  const t0 = performance.now();
  say('启动 MOGA…');
  await start();
  // the service worker hands the stage's requests (media, footage, code layers) to MOGA in this page, as boot.ts does
  const handle = server({ registry, projectDir: PROJECT, contextOf });
  navigator.serviceWorker.addEventListener('message', (e: MessageEvent) => {
    const d = e.data as { moga?: string; method: string; url: string; headers: Record<string, string>; body?: ArrayBuffer };
    if (d?.moga !== 'request') return;
    const port = e.ports[0]!;
    const closed = new AbortController();
    port.onmessage = (m) => m.data === 'close' && closed.abort();
    handle(
      d,
      {
        head: (status, headers) => port.postMessage({ head: [status, headers] }),
        chunk: (b) => port.postMessage({ chunk: b }),
        end: () => {
          port.postMessage({ end: true });
          void flush();
        },
      },
      closed.signal,
    );
  });
  navigator.serviceWorker.startMessages();
  if (!navigator.serviceWorker.controller) {
    const claimed = new Promise<void>((ok) => navigator.serviceWorker.addEventListener('controllerchange', () => ok(), { once: true }));
    (await navigator.serviceWorker.ready).active?.postMessage('claim');
    await claimed;
  }
  result.bootMs = performance.now() - t0;
  add('设备', `${screen.width}×${screen.height} @${devicePixelRatio}x`, navigator.userAgent.replace(/^Mozilla\/5\.0 /, ''));
  add('启动引擎', ms(performance.now() - t0), '工程、注册表、service worker');
  add('WebCodecs', typeof VideoEncoder === 'undefined' ? '无' : 'VideoEncoder 有', typeof AudioEncoder === 'undefined' ? '无 AudioEncoder' : 'AudioEncoder 有');
  say('实时播放…');
  await preview();
  say('截帧…');
  await profile();
  if (q.get('variants')) {
    await profile('dpr1', { dpr: 1 });
    await profile('dpr1 无字体', { dpr: 1, embedFonts: false });
    await profile('dpr1 html-in-canvas', { dpr: 1, engine: 'html-in-canvas' });
  }
  if (q.get('only') === 'profile') {
    document.title = 'BENCH DONE';
    return;
  }
  await capture();
  say('导出…');
  await exports();
  const m = memory();
  if (m) add('JS 堆', `${(m / 1e6).toFixed(0)} MB`);
  result.totalMs = performance.now() - t0;
  say(`完成，共 ${((performance.now() - t0) / 1000).toFixed(0)} 秒`);
  document.getElementById('json')!.textContent = JSON.stringify(result);
  document.title = 'BENCH DONE';
}

run().catch((e) => {
  say(`失败：${(e as Error).message}`);
  document.getElementById('json')!.textContent = JSON.stringify({ ...result, error: String((e as Error)?.stack ?? e) });
  document.title = 'BENCH FAILED';
});
