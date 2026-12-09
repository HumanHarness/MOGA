// The seam between the UI engine (NSH) and the render pipeline, as JSON lines over stdio. The UI never draws a
// frame and the pipeline never draws UI: properties and edits go in, frames come out.
//   {"op":"load","source":"<film …>"}            -> {"ok":true,"frames":240,"fps":60,"properties":[…]}
//   {"op":"set","path":"#card","prop":"fill","value":"#FFD8E4"}  -> {"ok":true}
//   {"op":"key","path":"#dot","prop":"x","t":1,"value":1800}     -> {"ok":true}
//   {"op":"frame","n":60,"scale":0.5}            -> {"ok":true,"png":"<base64>"}   (a real build: a shared GPU texture)
//   {"op":"source"}                              -> {"ok":true,"source":"<film …>"}  (what the model reads next turn)
import readline from 'node:readline';
import { Film } from './engine.mjs';
let film;
const ops = {
  load: (m) => {
    film = new Film(m.source);
    return { frames: film.frames, fps: film.fps, properties: film.properties() };
  },
  set: (m) => (film.set(m.path, m.prop, String(m.value)), {}),
  key: (m) => (film.setKey(m.path, m.prop, m.t, m.value), {}),
  frame: (m) => {
    const t = performance.now();
    const cv = film.draw(m.n, m.scale ?? 1);
    return { ms: +(performance.now() - t).toFixed(1), png: cv.toBuffer('image/png').toString('base64') };
  },
  properties: () => ({ properties: film.properties() }),
  source: () => ({ source: film.source() }),
};
for await (const line of readline.createInterface({ input: process.stdin })) {
  try {
    const m = JSON.parse(line);
    process.stdout.write(JSON.stringify({ ok: true, ...ops[m.op](m) }) + '\n');
  } catch (e) {
    process.stdout.write(JSON.stringify({ ok: false, error: e.message }) + '\n');
  }
}
