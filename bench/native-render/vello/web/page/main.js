// The prototype preview: display lists made ahead (frames.ndjson, one frame per line), drawn by the painter compiled
// to wasm into the canvas with WebGPU. ?frames=<url> picks the list; ?play=1 starts playing; window.PREVIEW reports.
import init, { Stage } from './pkg/mogaweb.js';
import { Footage } from '/runtime/footage.ts';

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
  // Clips: decoded in the page with WebCodecs (runtime/footage.ts, the Studio's own decoder: a little ahead of the
  // playhead, from the clip's H.264 proxy when it needs one), each decoded frame copied GPU to GPU into the painter's
  // ring of textures (q ring=N frames a clip, default 60), so a frame seen once draws again without decoding.
  const { dir } = await (await fetch('/project.json')).json();
  const clipOps = lines.map((l) => (l.includes('"frame":') ? JSON.parse(l).ops.filter((o) => o.k === 'image' && o.frame !== undefined) : []));
  const clips = new Map();
  // a paused frame whose clip frame was not decoded yet draws again when it is (set once draw is)
  let redraw = () => {};
  if (q.has('ring')) stage.set_ring(+q.get('ring'));
  const openClip = async (src, fps) => {
    const rel = dir && src.startsWith(dir + '/') ? src.slice(dir.length + 1) : src;
    // the first ask starts making the clip's proxy when it needs one: asked again until it is there
    for (let i = 0; i < 60; i++) {
      const fo = await Footage.open(rel, fps);
      if (fo) {
        fo.onFrame = () => {
          for (const [p, f] of fo.decoded()) stage.add_frame(src, p, f);
          redraw();
        };
        return fo;
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
    console.warn('clip not decodable in the page', src);
    return null;
  };
  for (const ops of clipOps) for (const o of ops) if (!clips.has(o.src)) clips.set(o.src, openClip(o.src, o.fps || 30));
  await Promise.all(clips.values());
  for (const [k, v] of clips) clips.set(k, await v);
  let waiting = false;
  // each clip in frame i: its frame from the ring, decoded now when it is not there yet (keeping the decoder ahead)
  const feed = (i) => {
    waiting = false;
    for (const o of clipOps[i]) {
      const fo = clips.get(o.src);
      if (!fo) continue;
      const p = fo.frameOf(o.frame);
      const ahead = [1, 2, 3, 4].every((k) => stage.has_frame(o.src, fo.frameOf(o.frame + k)));
      if (!stage.has_frame(o.src, p) || !ahead) {
        const r = fo.frame(o.frame);
        for (const [k, f] of fo.decoded()) stage.add_frame(o.src, k, f);
        if (!stage.has_frame(o.src, p)) {
          waiting = true;
          if (r) stage.show_frame(o.src, fo.frameOf(r.n));
          continue;
        }
      }
      stage.show_frame(o.src, p);
    }
  };
  await Promise.all(
    [...srcs].map(async (src) => {
      const bmp = await createImageBitmap(await (await fetch('/abs' + src)).blob());
      const cv = new OffscreenCanvas(bmp.width, bmp.height);
      const g = cv.getContext('2d');
      g.drawImage(bmp, 0, 0);
      stage.add_picture(src, bmp.width, bmp.height, new Uint8Array(g.getImageData(0, 0, bmp.width, bmp.height).data.buffer));
    }),
  );
  // Picking (docs/decisions/studio.md §1, §5): the painter reports each drawn op's bounds after every draw. An element
  // is a top-level layer: an op's id up to its first '/' or '#'. A press toggles the topmost element under it, those
  // covering nearly the whole frame (grounds, grain, vignettes) coming last; a press on nothing clears; Option picks
  // that one alone; a drag draws a box that adds every element it touches.
  const ov = document.getElementById('ov');
  const sel = document.getElementById('sel');
  const picked = new Set();
  let hover = null,
    box = null;
  const elements = () => {
    const m = new Map();
    for (const [id, x0, y0, x1, y1] of JSON.parse(stage.hits())) {
      const k = id.split(/[/#]/)[0];
      const r = m.get(k);
      if (r) {
        m.delete(k); // re-added: later draws are on top
        m.set(k, [Math.min(r[0], x0), Math.min(r[1], y0), Math.max(r[2], x1), Math.max(r[3], y1)]);
      } else m.set(k, [x0, y0, x1, y1]);
    }
    return m;
  };
  const vast = ([x0, y0, x1, y1]) => (Math.min(x1, 1920) - Math.max(x0, 0)) * (Math.min(y1, 1080) - Math.max(y0, 0)) > 0.9 * 1920 * 1080;
  const at = (x, y) => {
    const under = [...elements()].reverse().filter(([, r]) => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3]);
    return (under.find(([, r]) => !vast(r)) || under[0] || [null])[0];
  };
  const toFrame = (e) => {
    const b = ov.getBoundingClientRect();
    return [((e.clientX - b.left) / b.width) * 1920, ((e.clientY - b.top) / b.height) * 1080];
  };
  const rect = (r, cls) => `<rect class="${cls}" x="${r[0]}" y="${r[1]}" width="${r[2] - r[0]}" height="${r[3] - r[1]}"/>`;
  const paintPicks = () => {
    const els = elements();
    let s = '';
    if (hover && !picked.has(hover) && els.has(hover)) s += rect(els.get(hover), 'hover');
    for (const k of picked) if (els.has(k)) s += rect(els.get(k), 'pick');
    if (box) s += rect([Math.min(box[0], box[2]), Math.min(box[1], box[3]), Math.max(box[0], box[2]), Math.max(box[1], box[3])], 'box');
    ov.innerHTML = s;
    sel.textContent = picked.size ? `已选 ${picked.size}：${[...picked].join('、')}` : '未选中';
  };
  let down = null;
  ov.onpointerdown = (e) => {
    ov.setPointerCapture(e.pointerId);
    down = toFrame(e);
  };
  ov.onpointermove = (e) => {
    const [x, y] = toFrame(e);
    if (down && Math.hypot(x - down[0], y - down[1]) > 6) box = [down[0], down[1], x, y];
    else if (!down) hover = at(x, y);
    paintPicks();
  };
  ov.onpointerup = (e) => {
    if (!down) return;
    if (box) {
      const [x0, x1] = [Math.min(box[0], box[2]), Math.max(box[0], box[2])];
      const [y0, y1] = [Math.min(box[1], box[3]), Math.max(box[1], box[3])];
      for (const [k, r] of elements()) if (r[0] <= x1 && r[2] >= x0 && r[1] <= y1 && r[3] >= y0 && !vast(r)) picked.add(k);
    } else {
      const k = at(...down);
      if (!k) picked.clear();
      else if (e.altKey) {
        picked.clear();
        picked.add(k);
      } else if (picked.has(k)) picked.delete(k);
      else picked.add(k);
    }
    down = box = null;
    paintPicks();
  };
  ov.onpointerleave = () => {
    hover = null;
    if (!down) paintPicks();
  };
  window.pickAt = (x, y, alt) => {
    down = [x, y];
    ov.onpointerup({ altKey: !!alt });
    return [...picked];
  };
  window.boxPick = (x0, y0, x1, y1) => {
    down = [x0, y0];
    box = [x0, y0, x1, y1];
    ov.onpointerup({});
    return [...picked];
  };

  // LUTs the grades name, read as text
  const luts = new Set();
  for (const l of lines) for (const m of l.matchAll(/"lut":"([^"]+)"/g)) luts.add(m[1]);
  await Promise.all([...luts].map(async (p) => stage.add_lut(p, await (await fetch('/abs' + p)).text())));
  const slider = document.getElementById('t');
  slider.max = String(lines.length - 1);
  const fps = JSON.parse(lines[0]).fps || 60;
  let n = 0,
    playing = q.has('play'),
    last = 0;
  const draw = (i) => {
    const t0 = performance.now();
    feed(i);
    stage.draw(lines[i], '#000000');
    const ms = performance.now() - t0;
    report.drawMs.push(ms);
    report.frames++;
    const recent = report.drawMs.slice(-60);
    paintPicks();
    stats.textContent = `第 ${i} 帧 · 绘制 ${ms.toFixed(1)} ms · 近 60 帧平均 ${(recent.reduce((a, b) => a + b, 0) / recent.length).toFixed(1)} ms`;
  };
  redraw = () => {
    if (!playing && waiting) draw(n);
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
    let late = 0;
    let prev = performance.now();
    for (let i = 0; i < lines.length; i++) {
      await new Promise(requestAnimationFrame);
      const now = performance.now();
      gapMs.push(now - prev);
      prev = now;
      const t0 = performance.now();
      feed(i);
      if (waiting) late++;
      stage.draw(lines[i], '#000000');
      drawMs.push(performance.now() - t0);
    }
    // the GPU's share: wait for the last frame's work to finish
    const t0 = performance.now();
    await stage.snapshot();
    return { frames: lines.length, drawMs, gapMs, lastFrameFlushMs: performance.now() - t0, ringFrames: stage.ring_frames(), late };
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
  window.picks = () => [...picked];
  report.ready = true;
  requestAnimationFrame(tick);
} catch (e) {
  report.error = String(e?.stack || e);
  stats.textContent = '出错：' + e;
  console.error(e);
}
