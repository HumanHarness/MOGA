// The engine in a browser tab: the Wasm build (engine/pkg, from wasm-bindgen) in the engine worker
// (runtime/engine-worker.ts, drawing into this page's canvas handed to it as an OffscreenCanvas), spoken to in the
// engine protocol (engine/src/protocol.rs), with the stage's faces (/out/fonts/faces.json). It draws either a source in
// the engine's format (engine/fixture/source, compiled and sampled in Wasm as natively) or display lists as
// `moga-gpu --frames` reads them (/out/frames.jsonl).
//   ?source=field.tsx&play           plays the source in real time and reports frames per second
//   ?source=field.tsx&bench=300      draws 300 frames back to back with no clock (then reads one back, so the GPU has
//                                    finished them) and reports how many a second it could draw
//   ?source=field.tsx&frame=45       reads that frame's pixels back (add &show to draw it on the canvas instead)
//   ?source=clip.tsx&hold            loads it and stays open: window.mogaRead(frame) reads any frame back, in any order;
//                                    mogaPlanes(frame) reads it as an export's planes, mogaMix(sounds, from, len) mixes
//                                    sounds with the engine's mixer, and mogaExport({ from, to, crf?,
//                                    bitrate?, sounds? }) exports frames [from, to) to an MP4 with WebCodecs (runtime/engine-export.ts)
//   ?frame=60       reads that frame of the display lists back from the GPU (what engine/web/check.ts compares)
//   ?frame=60&show  draws it on the canvas
//   ?play      plays every frame in a loop and reports frames per second
//   &page      runs the engine on this page instead of in its worker
//   &browser-rgb  clips' frames converted to RGB by the browser, not by the engine from their planes
//   &opfs=media/a.png,media/b.svg  those files copied into OPFS, and clips, pictures and files read from there
//   &pages=canvas <Html> pages drawn by this browser with HTML-in-Canvas (engine/web/pages-check.ts), their src under /source/
import { openEngine } from '/runtime/engine-client.ts';
import { encodePicture, encodeSound, joinFilm, mixSound } from '/runtime/engine-export.ts';
import { load } from '/runtime/engine-media.ts';

const status = document.getElementById('status');
const say = (s) => (status.textContent = s);
const params = new URLSearchParams(location.search);

try {
  let played = null;
  // the web version's store: the files named copied into OPFS first, and the engine reading them from there
  const opfs = params.get('opfs');
  if (opfs) {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('moga-check', { create: true });
    for (const src of opfs.split(',')) {
      let d = root;
      const parts = src.split('/');
      for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
      const w = await (await d.getFileHandle(parts.at(-1), { create: true })).createWritable();
      await w.write(await (await fetch('/' + src)).arrayBuffer());
      await w.close();
    }
  }
  // clips and pictures this browser cannot decode, as the engine says them (read by checks)
  window.mogaUnplayable = [];
  const engine = await openEngine(document.getElementById('stage'), (e) => (e.moga === 'unplayable' ? window.mogaUnplayable.push(e) : played?.(e)), {
    page: params.has('page'),
    browserRgb: params.has('browser-rgb'),
    pages: params.get('pages') ?? undefined,
    pageBase: '/source/',
    opfs: opfs ? 'moga-check' : undefined,
  });
  const faces = await (await fetch('/out/fonts/faces.json')).json();
  for (const f of faces) {
    const bytes = new Uint8Array(await (await fetch('/out/fonts/' + f.file.split(/[\\/]/).pop())).arrayBuffer());
    await engine.ask(
      {
        op: 'font',
        family: f.family,
        ranges: f.ranges,
        weight: f.weight ?? undefined,
        italic: !!f.italic,
      },
      bytes,
    );
  }
  const report = (shown, t0, extra) => {
    const s = (performance.now() - t0) / 1000;
    if (shown % 30 === 0) say(`${(shown / s).toFixed(1)} frames/s shown`);
    window.moga = { shown, seconds: s, where: engine.where, ...extra };
  };
  const read = async ({ bytes }, extra) => {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    window.moga = { ...extra, where: engine.where, pixels: btoa(bin) };
  };
  if (params.has('source')) {
    const name = params.get('source');
    const { entry, files } = await (await fetch('/files/' + name)).json();
    const { answer: checked } = await engine.ask({ op: 'load', entry, files });
    const errors = checked.diagnostics.filter((d) => d.severity === 'error');
    if (errors.length) throw new Error(errors.map((d) => `${d.line}:${d.column} ${d.message}`).join('\n'));
    const { answer: meta } = await engine.ask({ op: 'meta' });
    if (params.has('bench')) {
      const n = Number(params.get('bench')) || 300;
      const t0 = performance.now();
      for (let i = 0; i < n; i++)
        await engine.ask({
          op: 'draw',
          at: { frame: i % meta.frames, rate: meta.rate },
        });
      await engine.ask({ op: 'pixels', at: { frame: 0, rate: meta.rate } });
      const seconds = (performance.now() - t0) / 1000;
      say(`${(n / seconds).toFixed(1)} frames/s at most`);
      window.moga = {
        bench: { frames: n, seconds, fps: n / seconds },
        where: engine.where,
        size: [meta.width, meta.height],
      };
      throw null;
    }
    if (params.has('hold')) {
      // stays open for its caller to read frames in any order, one engine throughout (engine/web/media-check.ts)
      const base64 = (bytes) => {
        let bin = '';
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        return btoa(bin);
      };
      window.mogaRead = async (frame) => base64((await engine.ask({ op: 'pixels', at: { frame, rate: meta.rate } })).bytes);
      // a baked frame's file (out/baked/frames/<key>.rgba.z) decoded by the engine: its pixels, or why not, and how long it took
      window.mogaBaked = async (src, size) => {
        const file = new Uint8Array(await (await fetch('/source/' + src)).arrayBuffer());
        const t0 = performance.now();
        const a = await engine.ask({ op: 'baked', name: src.split('/').pop(), size }, file);
        const ms = +(performance.now() - t0).toFixed(2);
        return a.bytes?.length ? { pixels: base64(a.bytes), ms } : { miss: a.answer?.miss ?? 'none', ms };
      };
      window.mogaPlanes = async (frame) => base64((await engine.ask({ op: 'planes', at: { frame, rate: meta.rate } })).bytes);
      // the sound files decoded by this browser, at 48 kHz stereo, interleaved (what the engine's mixer takes)
      const samplesOf = async (sounds) => {
        const held = new Map();
        for (const { src } of sounds) {
          if (held.has(src)) continue;
          const bytes = await (await fetch('/source/' + src.replace(/^\.?\//, ''))).arrayBuffer();
          const buf = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(bytes).catch(() => null);
          const l = buf?.getChannelData(0) ?? [],
            r = buf?.numberOfChannels > 1 ? buf.getChannelData(1) : l;
          const out = new Float32Array(l.length * 2);
          for (let i = 0; i < l.length; i++) [out[2 * i], out[2 * i + 1]] = [l[i], r[i]];
          held.set(src, out);
        }
        return {
          frames: (src) => held.get(src).length / 2,
          read: (src, from, frames) => held.get(src).subarray(from * 2, (from + frames) * 2),
        };
      };
      window.mogaMix = async (sounds, from, len) => {
        const m = await mixSound(sounds, await samplesOf(sounds), from, len);
        if (!m) return null;
        const parts = [];
        for (let pcm; (pcm = m.next());) parts.push(pcm);
        m.free();
        return base64(new Uint8Array(await new Blob(parts).arrayBuffer()));
      };
      // its picture in one part, its sound beside it, put together as the tab's export does (web/src/engine-draw.ts)
      window.mogaExport = async ({ sounds, audioBitrate, ...o }) => {
        const file = async (make) => {
          const parts = [];
          const made = await make((bytes, at) => void parts.push([bytes.slice(), at]));
          const bytes = new Uint8Array(Math.max(...parts.map(([b, at]) => at + b.length)));
          for (const [b, at] of parts) bytes.set(b, at);
          return { made, bytes };
        };
        const { BufferSource } = await load();
        const { codec, from, to } = o;
        const seconds = (n) => (n * meta.rate.den) / meta.rate.num;
        const picture = await file((write) =>
          encodePicture(engine.ask, { ...o, rate: meta.rate, start: from, write, onFrame: (n) => say(`${n} of ${to - from} frames`) }),
        );
        const mix = sounds?.length && (await mixSound(sounds, await samplesOf(sounds), seconds(from), seconds(to - from)));
        const sound = mix && (await file((write) => encodeSound(mix, { codec, bitrate: audioBitrate, write })));
        mix?.free();
        const film = await file((write) =>
          joinFilm({
            codec,
            rate: meta.rate,
            parts: [{ from, to, file: new BufferSource(picture.bytes) }],
            sound: sound && new BufferSource(sound.bytes),
            write,
          }),
        );
        const { to: _, stream: _s, ...said } = picture.made;
        return { ...said, frames: to - from, ...(sound && { sound: sound.made }), bytes: base64(film.bytes) };
      };
      window.moga = {
        ready: true,
        where: engine.where,
        size: [meta.width, meta.height],
        frames: meta.frames,
      };
      throw null;
    }
    if (params.has('play')) {
      // the engine's own clock, in its worker: each frame it drew is said here
      let shown = 0;
      const t0 = performance.now();
      played = (e) => {
        if (e.moga === 'ended') return engine.play(0, []);
        report(++shown, t0, { frame: e.frame });
      };
      engine.play(0, []);
    } else {
      const at = { frame: Number(params.get('frame') ?? 0), rate: meta.rate };
      if (params.has('show'))
        window.moga = {
          drawn: at.frame,
          where: engine.where,
          ...(await engine.ask({ op: 'draw', at })).answer,
        };
      else await read(await engine.ask({ op: 'pixels', at }), { drawn: at.frame });
      say('');
    }
    throw null;
  }
  const frames = (await (await fetch('/out/frames.jsonl')).text()).trim().split('\n');
  const byN = new Map(frames.map((l) => [JSON.parse(l).n, l]));
  if (params.has('play')) {
    let i = 0,
      shown = 0;
    const t0 = performance.now();
    const tick = async () => {
      await engine.ask({
        op: 'drawList',
        frame: JSON.parse(frames[i++ % frames.length]),
      });
      report(++shown, t0);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  } else {
    const n = Number(params.get('frame') ?? JSON.parse(frames[0]).n);
    const line = byN.get(n);
    if (!line) throw new Error(`no frame ${n} in frames.jsonl`);
    if (params.has('show')) {
      window.moga = {
        drawn: n,
        ...(await engine.ask({ op: 'drawList', frame: JSON.parse(line) })).answer,
      };
    } else {
      // the frame's pixels read back from the GPU, for engine/web/check.ts: the engine's own pixels, which a
      // screenshot of the canvas would give only after the page's compositing
      await read(await engine.ask({ op: 'pixelsList', frame: JSON.parse(line) }), { drawn: n });
    }
    say('');
  }
} catch (e) {
  // null: a source was handled and nothing else is to run
  if (e !== null) {
    say(String(e));
    window.moga = { error: String(e) };
  }
}
