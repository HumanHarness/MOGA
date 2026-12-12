// Runs inside NSH's macOS WebView, on the Studio's stage page (runtime/stage.html with runtime/host.ts): live.mjs.
// Drives the stage with the messages the Studio sends and records every frame its clock draws while playing.
const post = (m) => window.postMessage(JSON.stringify(m), '*');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function fail(e) {
  await fetch('/trial/error', { method: 'POST', body: String(e?.stack || e) });
  window.nsh?.postMessage('failed');
}

// What the host answers the app (window.nsh.postMessage), heard on its way out: host.ts looks window.nsh up on each reply.
const heard = new Set();
function hearReplies() {
  const real = window.nsh;
  const send = real.postMessage.bind(real);
  const tap = (s) => {
    if (typeof s === 'string' && s.startsWith('{')) {
      const m = JSON.parse(s);
      for (const h of heard) h(m);
    }
    send(s);
  };
  try {
    window.nsh = { ...real, postMessage: tap };
  } catch {}
  if (window.nsh.postMessage !== tap) real.postMessage = tap;
}
const until = (ok, ms = 120000) =>
  new Promise((resolve, reject) => {
    const h = (m) => {
      if (m.type === 'error') reject(new Error(m.message));
      if (ok(m)) {
        heard.delete(h);
        clearTimeout(timer);
        resolve(m);
      }
    };
    const timer = setTimeout(() => (heard.delete(h), reject(new Error('timed out'))), ms);
    heard.add(h);
  });

/** The display's frame interval, ms (median of 120 animation frames). */
async function refresh() {
  const ts = [];
  await new Promise((done) => {
    const f = (t) => (ts.push(t), ts.length > 120 ? done() : requestAnimationFrame(f));
    requestAnimationFrame(f);
  });
  const d = ts
    .slice(1)
    .map((t, i) => t - ts[i])
    .sort((a, b) => a - b);
  return d[d.length >> 1];
}

/** Plays the whole film once; per frame drawn: [n, done, js, next, late] in ms from the animation frame that drew it. */
async function pass(fps) {
  const rows = [];
  let late = 0;
  // a video layer painted with a frame other than its own (still decoding) says so (runtime/preview-clips.ts)
  const lateFrame = (e) => e.detail && e.detail.n !== e.detail.target && late++;
  document.addEventListener('moga:frame', lateFrame, true);
  const ch = new MessageChannel();
  ch.port1.onmessage = (e) => (rows[e.data][1] = performance.now() - rows[e.data].start);
  let frameStart = 0;
  const clock = (t) => {
    frameStart = t;
    if (on) requestAnimationFrame(clock);
  };
  let on = true;
  requestAnimationFrame(clock);
  const time = (m) => {
    if (m.type !== 'time') return;
    // the stage drew this frame in the animation frame now running (host.ts replies right after drawing it)
    const start = document.timeline?.currentTime ?? frameStart;
    // and whether the frame was shown from a baked picture (runtime/baked.ts draws it on its own canvas over the page)
    const shown = document.querySelector('#stage canvas.baked');
    const row = [Math.round(m.t * fps), null, performance.now() - start, null, late, shown && shown.style.display !== 'none' ? 1 : 0];
    row.start = start;
    late = 0;
    const i = rows.push(row) - 1;
    // a task posted now runs once this animation frame has done its style, layout and paint
    ch.port2.postMessage(i);
    requestAnimationFrame((t) => (row[3] = t - start));
  };
  // the stage's own timing of each second played live (runtime/frame-pace.ts), where the stage sends it
  const pace = [];
  // and the seconds it says it showed baked (runtime.ts "moga:baked", host.ts "baked-second")
  const baked = [];
  const paced = (m) => {
    if (m.type === 'pace') pace.push({ second: m.second, frames: m.frames, skipped: m.skipped, p95Ms: m.p95Ms, fps: m.fps });
    if (m.type === 'baked-second') baked.push([m.second, m.ok]);
  };
  // what the baked frame store asked for and could not find (runtime/baked.ts)
  const store = { need: 0, missing: 0 };
  const stage = document.getElementById('stage');
  const need = () => store.need++;
  const missing = () => store.missing++;
  stage.addEventListener('moga:frame-need', need);
  stage.addEventListener('moga:frame-missing', missing);
  heard.add(time);
  heard.add(paced);
  post({ type: 'play', t: 0 });
  await until((m) => m.type === 'ended', 600000);
  heard.delete(time);
  await sleep(200);
  heard.delete(paced);
  stage.removeEventListener('moga:frame-need', need);
  stage.removeEventListener('moga:frame-missing', missing);
  on = false;
  document.removeEventListener('moga:frame', lateFrame, true);
  await sleep(500);
  return { frames: rows.map((r) => r.map((v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v))), pace, baked, store };
}

try {
  const q = new URLSearchParams(location.search);
  if (!q.has('run')) {
    const next = await (await fetch('/trial/next')).json();
    if (next.done) window.nsh.postMessage('finished');
    else location.replace('/runtime/trial.html?run=' + next.index);
  } else {
    const run = await (await fetch('/trial/current')).json();
    await window.ready;
    hearReplies();
    const refreshMs = await refresh();
    // as the Studio loads a composition into its preview (studio/features/preview-stage.ts); with a bake, its keys
    // first and its frame parts once loaded, as studio/features/bake-preview.ts hands them
    if (run.bakeKeys) post({ type: 'baked', revision: 1, bakeKeys: run.bakeKeys });
    post({
      revision: 1,
      type: 'load',
      composition: run.composition,
      theme: run.theme,
      motion: run.motion,
      previewScale: 1,
      bakeScale: run.scale,
      tune: null,
      group: '',
      seq: 1,
    });
    await until((m) => m.type === 'loaded' && m.seq === 1);
    if (run.parts) post({ type: 'frame-parts', parts: run.parts, replace: true });
    await sleep(1000);
    await pass(run.fps); // warm: decoders, the page's layers, the clips' indexes
    const passes = [];
    for (let i = 0; i < run.passes; i++) passes.push(await pass(run.fps));
    const r = await fetch('/trial/result', {
      method: 'POST',
      body: JSON.stringify({
        refreshMs,
        timelineClock: typeof document.timeline?.currentTime === 'number',
        dpr: devicePixelRatio,
        view: [innerWidth, innerHeight],
        passes,
      }),
    });
    if (!r.ok) throw new Error(await r.text());
    location.replace('/runtime/trial.html');
  }
} catch (e) {
  await fail(e);
}
