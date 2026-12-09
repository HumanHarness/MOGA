// The prototype preview: display lists made ahead (frames.ndjson, one frame per line), drawn by the painter compiled
// to wasm into the canvas with WebGPU. ?frames=<url> picks the list; ?play=1 starts playing; window.PREVIEW reports.
import init, { Stage } from './pkg/mogaweb.js';

const q = new URLSearchParams(location.search);
const stats = document.getElementById('stats');
const report = (window.PREVIEW = { ready: false, frames: 0, drawMs: [], error: null });
try {
  await init();
  if (!navigator.gpu) throw new Error('这个浏览器没有 WebGPU');
  const canvas = document.getElementById('c');
  const stage = await Stage.create(canvas);
  if (q.has('clear')) {
    // a check of presenting alone: the canvas cleared red
    stage.resize(1920, 1080);
    stage.clear(1, 0, 0);
    window.stage = stage;
    report.ready = true;
    throw 'clear only';
  }
  // fonts: fonts.py's manifest and files
  const manifest = await (await fetch('fonts/manifest.json')).json();
  await Promise.all(manifest.map(async (f) => stage.add_font_file(f.file, new Uint8Array(await (await fetch('fonts/' + f.file)).arrayBuffer()))));
  stage.load_fonts(JSON.stringify(manifest));
  const lines = (await (await fetch(q.get('frames') || 'frames.ndjson')).text()).split('\n').filter(Boolean);
  // pictures the frames name, decoded by the browser
  const srcs = new Set();
  for (const l of lines) for (const m of l.matchAll(/"k":"image","[^}]*?"src":"([^"]+)"/g)) if (!/"frame":/.test(m[0])) srcs.add(m[1]);
  for (const l of lines) for (const m of l.matchAll(/"src":"([^"]+\.(?:webp|png|jpe?g))"/g)) srcs.add(m[1]);
  await Promise.all(
    [...srcs].map(async (src) => {
      const bmp = await createImageBitmap(await (await fetch('/abs' + src)).blob());
      const cv = new OffscreenCanvas(bmp.width, bmp.height);
      const g = cv.getContext('2d');
      g.drawImage(bmp, 0, 0);
      stage.add_picture(src, bmp.width, bmp.height, new Uint8Array(g.getImageData(0, 0, bmp.width, bmp.height).data.buffer));
    }),
  );
  const slider = document.getElementById('t');
  slider.max = String(lines.length - 1);
  const fps = JSON.parse(lines[0]).fps || 60;
  let n = 0,
    playing = q.has('play'),
    last = 0;
  const draw = (i) => {
    const t0 = performance.now();
    stage.draw(lines[i], '#000000');
    const ms = performance.now() - t0;
    report.drawMs.push(ms);
    report.frames++;
    const recent = report.drawMs.slice(-60);
    stats.textContent = `第 ${i} 帧 · 绘制 ${ms.toFixed(1)} ms · 近 60 帧平均 ${(recent.reduce((a, b) => a + b, 0) / recent.length).toFixed(1)} ms`;
  };
  slider.oninput = () => {
    n = +slider.value;
    draw(n);
  };
  document.getElementById('play').onclick = () => {
    playing = !playing;
  };
  const tick = (now) => {
    if (playing && now - last >= 1000 / fps - 1) {
      last = now;
      n = (n + 1) % lines.length;
      slider.value = String(n);
      draw(n);
    }
    requestAnimationFrame(tick);
  };
  // what the canvas shows: a frame drawn again and read back through a 2D canvas, as data URL (checks)
  window.stage = stage;
  // every frame once, one per animation frame: each draw's time and the gaps between animation frames (benches)
  window.bench = async () => {
    const drawMs = [],
      gapMs = [];
    let prev = performance.now();
    for (let i = 0; i < lines.length; i++) {
      await new Promise(requestAnimationFrame);
      const now = performance.now();
      gapMs.push(now - prev);
      prev = now;
      const t0 = performance.now();
      stage.draw(lines[i], '#000000');
      drawMs.push(performance.now() - t0);
    }
    // the GPU's share: wait for the last frame's work to finish
    const t0 = performance.now();
    await stage.snapshot();
    return { frames: lines.length, drawMs, gapMs, lastFrameFlushMs: performance.now() - t0 };
  };
  // frame i read back as a PNG data URL
  window.still = async (i) => {
    draw(i);
    const px = await stage.snapshot();
    const cv = new OffscreenCanvas(1920, 1080);
    cv.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(px.buffer), 1920, 1080), 0, 0);
    const b = await cv.convertToBlob();
    return await new Promise((ok) => {
      const r = new FileReader();
      r.onload = () => ok(r.result);
      r.readAsDataURL(b);
    });
  };
  window.grab = (i) => {
    if (i >= 0) draw(i);
    const cv = document.createElement('canvas');
    cv.width = 960;
    cv.height = 540;
    cv.getContext('2d').drawImage(canvas, 0, 0, 960, 540);
    return cv.toDataURL('image/png');
  };
  draw(0);
  report.ready = true;
  requestAnimationFrame(tick);
} catch (e) {
  report.error = String(e?.stack || e);
  stats.textContent = '出错：' + e;
  console.error(e);
}
