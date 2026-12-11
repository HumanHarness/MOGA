// The engine in a browser tab: the Wasm build (engine/pkg, from wasm-bindgen) draws the display lists that
// engine/frames.ts wrote (/out/frames.jsonl) with the stage's faces (/out/fonts/faces.json), over WebGPU.
//   ?frame=60       reads that frame's pixels back from the GPU (what engine/web/check.ts compares)
//   ?frame=60&show  draws it on the canvas
//   ?play      plays every frame in a loop and reports frames per second
import init, { createEngine } from '/pkg/moga_gpu.js';

const status = document.getElementById('status');
const say = (s) => (status.textContent = s);
const params = new URLSearchParams(location.search);

try {
  await init();
  if (!navigator.gpu) throw new Error('this browser has no WebGPU');
  const engine = await createEngine(document.getElementById('stage'));
  const faces = await (await fetch('/out/fonts/faces.json')).json();
  for (const f of faces) {
    const bytes = new Uint8Array(await (await fetch('/out/fonts/' + f.file.split('/').pop())).arrayBuffer());
    engine.addFont(bytes, f.family, new Uint32Array(f.ranges.flat()), f.weight, f.italic);
  }
  const frames = (await (await fetch('/out/frames.jsonl')).text()).trim().split('\n');
  const byN = new Map(frames.map((l) => [JSON.parse(l).n, l]));
  if (params.has('play')) {
    let i = 0,
      shown = 0,
      spent = 0;
    const t0 = performance.now();
    const tick = () => {
      const a = performance.now();
      engine.draw(frames[i++ % frames.length]);
      spent += performance.now() - a;
      shown++;
      const s = (performance.now() - t0) / 1000;
      if (shown % 30 === 0) say(`${(shown / s).toFixed(1)} frames/s shown, ${(spent / shown).toFixed(2)} ms of script per frame`);
      window.moga = { shown, seconds: s, scriptMs: spent / shown };
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  } else {
    const n = Number(params.get('frame') ?? JSON.parse(frames[0]).n);
    const line = byN.get(n);
    if (!line) throw new Error(`no frame ${n} in frames.jsonl`);
    if (params.has('show')) {
      window.moga = { drawn: n, ...JSON.parse(engine.draw(line)) };
    } else {
      // the frame's pixels read back from the GPU, for engine/web/check.ts (a headless Chromium draws WebGPU but does
      // not composite its canvas, and loses the device once a frame is presented there)
      const px = await engine.pixels(line);
      let bin = '';
      for (let i = 0; i < px.length; i += 0x8000) bin += String.fromCharCode(...px.subarray(i, i + 0x8000));
      window.moga = { drawn: n, pixels: btoa(bin) };
    }
    say('');
  }
} catch (e) {
  say(String(e));
  window.moga = { error: String(e) };
}
