// Runs inside NSH's macOS WebView on the stage page (read-split.mjs): the client half of showing a baked frame.
const now = () => performance.now();
const r2 = (v) => Math.round(v * 100) / 100;
const ch = new MessageChannel();
let after = null;
ch.port1.onmessage = () => after?.();
/** Resolves once the animation frame now running (or the next) has done its rendering. */
const rendered = () => new Promise((ok) => ((after = ok), ch.port2.postMessage(0)));
const frame = () => new Promise((ok) => requestAnimationFrame(ok));
let pong = null;
addEventListener('message', (e) => typeof e.data === 'string' && e.data.startsWith('pong ') && pong?.());

async function measure(part) {
  const { width: w, height: h } = part;
  const size = w * h * 4;
  const ids = part.files;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;object-fit:contain;z-index:9;background:#000';
  document.body.appendChild(canvas);
  const g = canvas.getContext('2d');
  // the bridge: page → app → page
  const bridge = [];
  for (let i = 0; i < 30; i++) {
    const t = now();
    await new Promise((ok) => ((pong = ok), window.nsh.postMessage('ping ' + i)));
    bridge.push(r2(now() - t));
  }
  // one frame at a time along the stage's path
  const rows = [];
  for (let round = 0; round < 2; round++)
    for (let j = 0; j < ids.length; j++) {
      const id = ids[(j * 7 + round * 3) % ids.length];
      const k = round + '-' + j;
      const t0 = now();
      const r = await fetch('/baked/rgba/' + id + '?bytes=' + size + '&k=' + k);
      const t1 = now();
      const buf = await r.arrayBuffer();
      const t2 = now();
      if (buf.byteLength !== size) throw new Error('short frame');
      const img = new ImageData(new Uint8ClampedArray(buf), w, h);
      const t3 = now();
      const copy = buf.slice(0);
      const t4 = now();
      await frame();
      const t5 = now();
      g.putImageData(img, 0, 0);
      const t6 = now();
      await rendered();
      const t7 = now();
      const m0 = now();
      const mr = await fetch('/trial/mem/' + id);
      const m1 = now();
      const mb = await mr.arrayBuffer();
      const m2 = now();
      if (mb.byteLength !== size || copy.byteLength !== size) throw new Error('short frame');
      rows.push({
        k,
        headersMs: r2(t1 - t0),
        bodyMs: r2(t2 - t1),
        imageMs: r2(t3 - t2),
        copyMs: r2(t4 - t3),
        putMs: r2(t6 - t5),
        renderMs: r2(t7 - t6),
        memHeadersMs: r2(m1 - m0),
        memBodyMs: r2(m2 - m1),
      });
    }
  const server = await (await fetch('/trial/server')).json();
  for (const row of rows) {
    const key = Object.keys(server).find((x) => x.endsWith(':' + row.k));
    row.serverMs = key ? server[key] : null;
  }

  // throughput: frames in memory, one put per animation frame for 3 s (each frame a different picture)
  const keep = Math.min(ids.length, Math.floor((600 * 2 ** 20) / size));
  const pictures = [];
  for (let i = 0; i < keep; i++) pictures.push(new ImageData(new Uint8ClampedArray(await (await fetch('/trial/mem/' + ids[i])).arrayBuffer()), w, h));
  const paced = [];
  let shown = 0;
  const until = now() + 3000;
  while (now() < until) {
    await frame();
    const t = now();
    g.putImageData(pictures[shown++ % keep], 0, 0);
    await rendered();
    paced.push(r2(now() - t));
  }
  const pacedFps = r2(shown / 3);
  pictures.length = 0;
  // throughput: HTTP reads from disk (the production route), n at a time, bytes made into ImageData
  const http = {};
  for (const route of ['disk', 'mem'])
    for (const n of [1, 2, 4, 6, 8]) {
      let done = 0,
        i = 0;
      const t = now(),
        end = t + 3000;
      await Promise.all(
        Array.from({ length: n }, async () => {
          while (now() < end) {
            const id = ids[i++ % ids.length];
            const b = await (await fetch(route === 'disk' ? '/baked/rgba/' + id + '?bytes=' + size + '&k=t' + i : '/trial/mem/' + id)).arrayBuffer();
            new ImageData(new Uint8ClampedArray(b), w, h);
            done++;
          }
        }),
      );
      http[route + n] = r2(done / ((now() - t) / 1000));
    }
  canvas.remove();
  return { width: w, height: h, bridgeMs: bridge, rows, paced: { fps: pacedFps, frameMs: paced, pictures: keep }, httpFps: http };
}

try {
  await window.ready;
  for (;;) {
    const next = await (await fetch('/trial/next')).json();
    if (next.done) break;
    const got = await measure(next.part);
    const r = await fetch('/trial/result', { method: 'POST', body: JSON.stringify(got) });
    if (!r.ok) throw new Error(await r.text());
  }
  window.nsh.postMessage('finished');
} catch (e) {
  await fetch('/trial/error', { method: 'POST', body: String(e?.stack || e) });
  window.nsh.postMessage('failed');
}
