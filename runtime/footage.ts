// A video layer's clip decoded in the page (WebCodecs), for playing in real time. Renders and a paused stage paint
// the stills the stage server makes; while the stage plays, decoding a still per frame costs too much, so the page
// decodes the clip itself, a little ahead of the playhead, and shows the frame the still for that moment shows: the
// server's index says which frame each still is (ops/references.ts footageIndex), so playing stays frame-exact.
// A frame not decoded in time is never guessed: the layer keeps the latest frame before it (the picture is late, and
// the stage says so), never one decoded for another moment.

import { askApp, canAsk } from './app-fetch.ts';

const PROJECT_DIRS = /^\/(media|out|assets|compositions)\//;
/** A video layer's src as the stage server and the clip cache name it: a project file without its leading slash. */
export const clipSrc = (src: string) => (PROJECT_DIRS.test(src) || !src.startsWith('/') ? src.replace(/^\//, '') : src);
/** Whether the page can ask a server for project files. The web version's preview is a sandboxed frame of no origin
 * (NSH's web view), which the tab's service worker never sees: its clips come inlined as data: URLs, and anything it
 * asks the site for (/footage, /baked/) is a 404 the browser also blocks across origins, an error in the console each
 * time it asks. Such a page asks for none of it. A frame of no origin whose base is a stage server (NSH's web target
 * on `moga serve`) can ask it all the same: it says so by fetching its document itself (runtime/host.ts load). The
 * phone app's stage (`?ask=app`, studio/in-app.ts) has an origin but no way to its engine: it asks the app too. */
let reached = globalThis.origin !== 'null' && new URLSearchParams(globalThis.location?.search).get('ask') !== 'app';
export const served = () => reached;

/** Project media is relative to the stage page, including when served under /p/<project>/. */
export const localMedia = (src: string) => (src.startsWith('/') ? '..' + src : src);

export async function decodedStill(src: string): Promise<HTMLImageElement | null> {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = (await (window as { mogaFetchUrl?: (u: string) => Promise<string> }).mogaFetchUrl?.(src).catch(() => src)) ?? src;
  return img.decode().then(
    () => img,
    () => null,
  );
}
/** The page fetched its document from its server, so it asks that server for footage and baked seconds too. */
export function reachedServer() {
  reached = true;
}
/** A file the page reads: fetched itself where it can, else asked of the app (runtime/app-fetch.ts). */
export const fetchFile = (url: string, init?: { headers?: Record<string, string>; cache?: RequestCache }) => (reached ? fetch(url, init) : askApp(url, init));

type Index = {
  codec: string;
  description: string;
  width: number;
  height: number;
  samples: { o: number; s: number; k: boolean; t: number }[];
  frames: number[];
  /** from the clip's proxy: its bytes are asked for with &proxy */
  proxy?: true;
  variant?: string;
};

/** Frames decoded ahead of the one on screen: 8, or fewer where 8 would hold more than BUDGET bytes of picture. */
const AHEAD = 8;
/**
 * Bytes of decoded frames ahead of the playhead, per clip (4:2:0, 1.5 bytes a pixel): 8 frames of 2160p fit, fewer of
 * larger frames. Fewer than 8 at 2160p60 (5 is 83 ms) let a hiccup of the decoder show as dropped frames (measured on
 * Windows, RTX 3090: 45 to 58 fps and 1 to 4 % dropped at 2 tracks, against a steady 60 with 8).
 */
const BUDGET = 128 << 20;
/** Bytes fetched at a time: a run of samples from a key frame, so one request feeds about a second of decoding. */
const RUN = 4 << 20;

export class Footage {
  private ix: Index;
  private url: string;
  /** decode order index of each frame in presentation order, and the reverse */
  private byShown: number[];
  private shownOf: Map<number, number>;
  private dec: VideoDecoder | null = null;
  private frames = new Map<number, VideoFrame>();
  /** the next sample to feed the decoder, and the frame it was last asked for */
  private fed = 0;
  private want = 0;
  private pumping = false;
  private gen = 0;
  private runs: { from: number; to: number; bytes: Promise<{ at: number; buf: ArrayBuffer }> }[] = [];
  private config: VideoDecoderConfig;
  private ahead: number;
  closed = false;
  /** Hears each frame the decoder puts out (a paused stage paints again when the frame it waits for is there). */
  onFrame?: () => void;
  /** A published segment can disappear between the index and its byte-range request. */
  onError?: () => void;

  /**
   * The clip, or null where the page cannot decode it in hardware (another codec, no WebCodecs, or only a software
   * decoder, which costs more than the stills: measured on an M3, 9 tracks of 1080p30 or 2 of 2160p60 played worse):
   * the layer keeps to stills. stage.html?decode=any allows a software decoder (the tests, on machines without one), as
   * does `anyDecoder` (a baked second: one stream, the whole picture, still cheaper decoded in software than painted).
   */
  static async open(src: string, fps: number, o: { anyDecoder?: boolean } = {}): Promise<Footage | null> {
    if (typeof VideoDecoder === 'undefined' || (!reached && !canAsk())) return null;
    const q = 'src=' + encodeURIComponent(src) + '&fps=' + fps;
    // a heavy clip plays from its proxy when it has one (ops/proxy.ts); stage.html?proxy=off plays the clip itself
    const proxy = o.anyDecoder || new URLSearchParams(location.search).get('proxy') === 'off' ? '' : '&proxy';
    const ix = (await fetchFile('../footage?' + q + proxy + '&index').then((r) => (r.ok ? r.json() : null))) as Index | null;
    if (!ix?.frames.length || !ix.samples.length) return null;
    const config = {
      codec: ix.codec,
      description: Uint8Array.from(atob(ix.description), (c) => c.charCodeAt(0)),
      codedWidth: ix.width,
      codedHeight: ix.height,
    };
    const any = o.anyDecoder || new URLSearchParams(location.search).get('decode') === 'any';
    const want: VideoDecoderConfig = any ? config : { ...config, hardwareAcceleration: 'prefer-hardware' };
    if (!(await VideoDecoder.isConfigSupported(want).catch(() => ({ supported: false }))).supported) return null;
    return new Footage(ix, '../footage?' + q + (ix.proxy ? '&proxy&variant=' + encodeURIComponent(ix.variant ?? '') : '') + '&bytes', want);
  }

  private constructor(ix: Index, url: string, config: VideoDecoderConfig) {
    this.ix = ix;
    this.config = config;
    this.url = url;
    this.ahead = Math.max(3, Math.min(AHEAD, Math.floor(BUDGET / (ix.width * ix.height * 1.5))));
    this.byShown = ix.samples.map((_, i) => i).sort((a, b) => ix.samples[a].t - ix.samples[b].t);
    this.shownOf = new Map(this.byShown.map((d, p) => [Math.round(ix.samples[d].t * 1e6), p]));
  }

  /** Split the page's cache between active video elements. A decoder still needs one frame to advance. */
  limitBytes(bytes: number) {
    this.ahead = Math.max(1, Math.min(AHEAD, Math.floor(Math.min(BUDGET, bytes) / (this.ix.width * this.ix.height * 1.5))));
  }

  /**
   * The frame for still n (n clamped to the clip) when it is decoded, else the latest decoded before it; with the
   * still that frame is (n itself when it is on time). Asks for it and the next few either way.
   */
  frame(n: number): { frame: VideoFrame; n: number } | null {
    if (this.closed) return null;
    const p = this.ix.frames[Math.max(0, Math.min(this.ix.frames.length - 1, Math.floor(n)))];
    // a seek whose frame is not out yet is let finish: dragging fast across key frames would otherwise start again
    // at every move and never show a thing (the frame it lands on shows, then the next seek goes where the playhead is)
    const hold = this.seeking && !!this.dec && !this.frames.has(p);
    let late = -1;
    if (!hold) {
      this.want = p;
      // keep the latest frame before p (shown while p is late) and those from p on
      for (const k of this.frames.keys()) if (k < p && k > late) late = k;
      for (const [k, f] of this.frames)
        if ((k < p && k !== late) || k > p + this.ahead * 2) {
          f.close();
          this.frames.delete(k);
        }
    }
    const d = this.byShown[p];
    // a jump back (or to a frame already decoded and let go) starts again from the key frame before it; so does a
    // jump forward past the next key frame, which skips decoding what lies between. Falling behind within a run
    // of frames never starts again, or decoding would chase the playhead from key frame to key frame for ever.
    if (!hold && !this.frames.has(p) && (!this.dec || d < this.start || p <= this.out || this.keyBefore(d) > this.fed)) this.seek(d);
    this.pump();
    const on = this.frames.get(p);
    if (on) return { frame: on, n: Math.floor(n) };
    late = -1;
    for (const k of this.frames.keys()) if (k < p && k > late) late = k;
    if (late < 0) return null;
    // the first still showing that frame
    let k = Math.floor(n);
    while (k > 0 && this.ix.frames[Math.min(k, this.ix.frames.length - 1)] > late) k--;
    return { frame: this.frames.get(late)!, n: k };
  }

  close() {
    this.closed = true;
    this.gen++;
    if (this.dec && this.dec.state !== 'closed') this.dec.close();
    this.dec = null;
    for (const f of this.frames.values()) f.close();
    this.frames.clear();
    this.runs = [];
  }

  private start = 0;
  /** started from a key frame and the frame asked for then is not decoded yet */
  private seeking = false;
  /** the latest frame (presentation order) the decoder has put out since it last started */
  private out = -1;
  private keyBefore(d: number) {
    let k = d;
    while (k > 0 && !this.ix.samples[k].k) k--;
    return k;
  }
  private seek(d: number) {
    const k = this.keyBefore(d);
    this.gen++;
    if (this.dec && this.dec.state !== 'closed') this.dec.close();
    for (const f of this.frames.values()) f.close();
    this.frames.clear();
    const gen = this.gen;
    this.dec = new VideoDecoder({
      output: (f) => {
        const p = this.shownOf.get(f.timestamp);
        if (gen !== this.gen || p === undefined) return f.close();
        this.out = Math.max(this.out, p);
        if (p >= this.want) this.seeking = false;
        // late frames still come in: the latest of them is what shows until the playhead's frame is there
        if (p > this.want + this.ahead * 2 || [...this.frames.keys()].some((k) => k > p && k <= this.want)) return f.close();
        for (const [k, g] of this.frames)
          if (k < p && k < this.want) {
            g.close();
            this.frames.delete(k);
          }
        this.frames.get(p)?.close();
        this.frames.set(p, f);
        this.pump();
        this.onFrame?.();
      },
      error: () => {
        if (gen === this.gen) this.failed();
      },
    });
    this.dec.configure(this.config);
    this.start = k;
    this.fed = k;
    this.out = -1;
    this.seeking = true;
  }

  private failed() {
    this.gen++;
    if (this.dec && this.dec.state !== 'closed') this.dec.close();
    this.dec = null;
    this.seeking = false;
    this.runs = [];
    this.onError?.();
  }

  // feed samples until the decoder holds what the next AHEAD frames need (a decoded frame, or the next frame asked
  // for, feeds it again); the last sample flushes it, so the clip's last frames come out too
  private async pump() {
    if (this.pumping) return;
    this.pumping = true;
    try {
      const S = this.ix.samples;
      while (!this.closed && this.dec && this.dec.state === 'configured' && this.dec.decodeQueueSize <= 4) {
        if (this.fed >= S.length) {
          if (this.fed++ === S.length) this.dec.flush().catch(() => {});
          break;
        }
        // decode order runs ahead of presentation by the reorder depth: a few samples past the last frame wanted
        if (this.fed > this.byShown[Math.min(this.byShown.length - 1, this.want + this.ahead)] + 4) break;
        const gen = this.gen;
        const s = S[this.fed];
        const bytes = await this.run(this.fed).catch(() => null);
        if (!bytes) {
          if (gen === this.gen) this.failed();
          continue;
        }
        const { at, buf } = bytes;
        if (gen !== this.gen || !this.dec || this.dec.state !== 'configured') continue;
        this.dec.decode(new EncodedVideoChunk({ type: s.k ? 'key' : 'delta', timestamp: Math.round(s.t * 1e6), data: new Uint8Array(buf, s.o - at, s.s) }));
        this.fed++;
      }
    } finally {
      this.pumping = false;
    }
  }

  // the bytes holding sample i: fetched with those after it, up to RUN bytes, and kept until playing moves past them
  private run(i: number): Promise<{ at: number; buf: ArrayBuffer }> {
    const S = this.ix.samples;
    this.runs = this.runs.filter((r) => r.to > this.start);
    const had = this.runs.find((r) => i >= r.from && i < r.to);
    if (had) return had.bytes;
    let lo = S[i].o,
      hi = S[i].o + S[i].s,
      j = i + 1;
    while (j < S.length && Math.max(hi, S[j].o + S[j].s) - Math.min(lo, S[j].o) <= RUN) {
      lo = Math.min(lo, S[j].o);
      hi = Math.max(hi, S[j].o + S[j].s);
      j++;
    }
    const bytes = fetchFile(this.url, { headers: { range: `bytes=${lo}-${hi - 1}` } })
      .then((r) => {
        if (!r.ok) throw new Error(`footage bytes: HTTP ${r.status}`);
        return r.arrayBuffer();
      })
      .then((buf) => {
        if (buf.byteLength !== hi - lo) throw new Error('incomplete footage byte range');
        return { at: lo, buf };
      });
    this.runs.push({ from: i, to: j, bytes });
    return bytes;
  }
}

/**
 * How a decoded frame reaches its layer's canvas: `webgl` (the frame uploaded as a texture and drawn as one quad, the
 * default) or `2d` (drawImage), stage.html?draw=2d|webgl. Both scale the frame to w × h with linear filtering. WebGL
 * because WebKit's drawImage of a VideoFrame waits on the GPU: in the Mac Studio's web view it held four 4K60 clips
 * to 12 frames a second and nine 1080p30 clips to 20, where the texture upload keeps every one at its full rate
 * (moga-diag, M3). A page keeps at most MAX_GL canvases on WebGL, under the engines' cap on live contexts (WebKit
 * and Chromium drop the oldest past 16); the layers after those, or a canvas whose context is refused or lost, draw
 * with 2d.
 */
const DRAW = new URLSearchParams(globalThis.location?.search ?? '').get('draw') === '2d' ? '2d' : 'webgl';
const MAX_GL = 12;
const gls = new WeakMap<HTMLCanvasElement, { gl: WebGLRenderingContext; tex: WebGLTexture } | null>();
/** canvases holding a WebGL context; one no longer in the page gives its context back when room is needed */
const live = new Set<HTMLCanvasElement>();
const room = () => {
  if (live.size < MAX_GL) return true;
  for (const c of live)
    if (!c.isConnected) {
      gls.get(c)?.gl.getExtension('WEBGL_lose_context')?.loseContext();
      gls.set(c, null);
      live.delete(c);
    }
  return live.size < MAX_GL;
};
export function drawFrame(cv: HTMLCanvasElement, f: VideoFrame, w: number, h: number) {
  if (cv.width !== w || cv.height !== h) [cv.width, cv.height] = [w, h];
  let g = gls.get(cv);
  if (g === undefined) {
    // a canvas keeps the context it was first given: WebGL while there is room for one, else 2d
    const gl = DRAW === 'webgl' && room() ? cv.getContext('webgl', { alpha: false, antialias: false, preserveDrawingBuffer: true }) : null;
    if (!gl) gls.set(cv, (g = null));
    else {
      live.add(cv);
      cv.addEventListener('webglcontextlost', () => (live.delete(cv), gls.set(cv, null)), { once: true });
      const sh = (type: number, src: string) => {
        const s = gl.createShader(type)!;
        gl.shaderSource(s, src);
        gl.compileShader(s);
        return s;
      };
      const p = gl.createProgram()!;
      gl.attachShader(p, sh(gl.VERTEX_SHADER, 'attribute vec2 a;varying vec2 v;void main(){v=vec2(a.x*.5+.5,.5-a.y*.5);gl_Position=vec4(a,0,1);}'));
      gl.attachShader(p, sh(gl.FRAGMENT_SHADER, 'precision mediump float;varying vec2 v;uniform sampler2D t;void main(){gl_FragColor=texture2D(t,v);}'));
      gl.linkProgram(p);
      gl.useProgram(p);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      const tex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      for (const [k, v] of [
        [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
        [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      ])
        gl.texParameteri(gl.TEXTURE_2D, k, v);
      gls.set(cv, (g = { gl, tex }));
    }
  }
  // no WebGL for this canvas: a canvas that had a context cannot take another, so a lost one stays blank until the
  // layer's next canvas (a 2d drawImage would throw on it)
  if (!g) {
    const c2 = cv.getContext('2d');
    if (c2) c2.drawImage(f, 0, 0, w, h);
    return;
  }
  const { gl } = g;
  gl.viewport(0, 0, w, h);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, f);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}
