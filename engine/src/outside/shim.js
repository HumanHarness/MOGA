// MOGA's clock for a page drawn as an <Html> element (docs/decisions/html-pages.md): requestAnimationFrame, timers,
// performance.now, Date, Math.random and crypto's random values made virtual, animations and media set to the page's time, window.moga (params,
// onFrame), and a frame marker under the page saying which frame it shows. Injected before the page's own scripts:
// by the CEF outside renderer (engine/src/outside/cef.rs) and by a browser page that draws pages itself (HTML-in-Canvas).
(() => {
  if (window.__moga) return;
  const EPOCH = Date.UTC(2026, 0, 1);
  const FAILED = 0xffff,
    LATE = 0xfffe,
    LOST = 0xfffd;
  // what the renderer reads: the console as the browser made it, since a page may silence its own
  const say = console.debug.bind(console);
  let now = 0,
    frame = -1,
    target = -1,
    step = 1000 / 30,
    seed = 1,
    ready = false;
  let shown = 0,
    waiting = 0,
    asks = 0,
    state = null,
    broken = null,
    dirty = false;
  // which ask the page was sent last, and which the picture shown is of: a frame asked for again with other
  // parameters has the same number
  let asked = 0,
    drawn = 0;
  Math.random = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  // the page's other source of chance, from a seed of its own: a page that asks it for ids leaves Math.random's sequence
  // as it was. The browser's own runs first: it refuses what it would refuse
  let bits = 2;
  const chance = Crypto.prototype.getRandomValues;
  Crypto.prototype.getRandomValues = function (into) {
    chance.call(this, into);
    const bytes = new Uint8Array(into.buffer, into.byteOffset, into.byteLength);
    for (let i = 0; i < bytes.length; i++) {
      bits = (bits * 16807) % 2147483647;
      bytes[i] = bits >> 8;
    }
    return into;
  };
  // only a secure context has it
  if (Crypto.prototype.randomUUID)
    Crypto.prototype.randomUUID = function () {
      const b = this.getRandomValues(new Uint8Array(16));
      b[6] = (b[6] & 0x0f) | 0x40;
      b[8] = (b[8] & 0x3f) | 0x80;
      const hex = Array.from(b, (v) => v.toString(16).padStart(2, '0')).join('');
      return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
    };
  // what the page does that no clock of ours reaches, once it does it: its frames may be others the next time, so none is
  // kept (docs/decisions/frame-supply.md#pages). Read as `__moga.live()`, and logged for the CEF renderer
  let alive = null;
  const live = (what) => {
    if (alive) return;
    alive = what;
    say('moga:live ' + what);
  };
  const lives = (what, names) => {
    for (const name of names)
      if (typeof window[name] === 'function')
        window[name] = new Proxy(window[name], {
          construct(made, args, by) {
            live(what);
            return Reflect.construct(made, args, by);
          },
        });
  };
  lives('starts a worker', ['Worker', 'SharedWorker']);
  lives('opens a live connection', ['WebSocket', 'EventSource', 'RTCPeerConnection', 'WebTransport']);
  if (window.MediaDevices?.prototype.getUserMedia) {
    const asks = MediaDevices.prototype.getUserMedia;
    MediaDevices.prototype.getUserMedia = function (...a) {
      live('reads a camera or a microphone');
      return asks.apply(this, a);
    };
  }
  const audio = window.BaseAudioContext && Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, 'currentTime');
  if (audio)
    Object.defineProperty(BaseAudioContext.prototype, 'currentTime', {
      ...audio,
      get() {
        // an OfflineAudioContext's time is that of what it renders
        if (this instanceof AudioContext) live('reads the audio clock');
        return audio.get.call(this);
      },
    });
  // The WebGL contexts the page draws with. One the browser takes away (a driver reset, its GPU process ended, too many
  // open) leaves its canvas blank from then on, though the page runs on: nothing this document draws is the page's
  // picture any more, and the renderer loads it again (docs/decisions/html-pages.md#a-lost-webgl-context). Held weakly:
  // a canvas the page let go of still goes.
  let gone = false,
    contexts = [];
  // those the page gave up itself (WEBGL_lose_context, as three.js's forceContextLoss does)
  const given = new WeakSet();
  // the GL errors `whole` met before the page read them, each kind once, as GL keeps them
  const errors = new WeakMap();
  const lost = () => {
    if (gone) return;
    gone = true;
    say('moga:lost ' + asked);
  };
  const getErrors = new Map();
  for (const name of ['WebGLRenderingContext', 'WebGL2RenderingContext']) {
    const proto = window[name] && window[name].prototype;
    if (!proto) continue;
    const { getError, getExtension } = proto;
    getErrors.set(proto, getError);
    proto.getError = function () {
      const met = errors.get(this) || new Set();
      const error = getError.call(this);
      if (error) met.add(error);
      const [first = 0] = met;
      met.delete(first);
      errors.set(this, met);
      return first;
    };
    proto.getExtension = function (what) {
      const got = getExtension.call(this, what);
      if (got && got.loseContext && !Object.hasOwn(got, 'loseContext')) {
        const lose = got.loseContext;
        got.loseContext = () => {
          given.add(this);
          lose.call(got);
        };
      }
      return got;
    };
  }
  for (const name of ['HTMLCanvasElement', 'OffscreenCanvas']) {
    const proto = window[name] && window[name].prototype;
    if (!proto) continue;
    const { getContext } = proto;
    proto.getContext = function (...a) {
      const gl = getContext.apply(this, a);
      if (gl && getErrors.has(Object.getPrototypeOf(gl)) && !contexts.some((c) => c.deref() === gl)) {
        contexts.push(new WeakRef(gl));
        this.addEventListener('webglcontextlost', () => given.has(gl) || lost(), true);
        this.addEventListener('webglcontextrestored', () => given.delete(gl), true);
      }
      return gl;
    };
  }
  // Whether every context is still there. The event of a loss comes after it, and a picture can come between: asking for
  // a context's error waits for the GPU's own answer, so what was drawn before this said yes was drawn.
  const whole = () => {
    contexts = contexts.filter((c) => {
      const gl = c.deref();
      if (!gl) return false;
      if (given.has(gl) || gone) return true;
      const error = getErrors.get(Object.getPrototypeOf(gl)).call(gl);
      if (gl.isContextLost()) lost();
      else if (error) errors.set(gl, (errors.get(gl) || new Set()).add(error));
      return true;
    });
    return !gone;
  };
  const realRAF = window.requestAnimationFrame.bind(window);
  const realTimeout = window.setTimeout.bind(window);
  performance.now = () => now;
  const RealDate = Date;
  window.Date = class extends RealDate {
    constructor(...a) {
      if (a.length) super(...a);
      else super(EPOCH + now);
    }
    static now() {
      return EPOCH + now;
    }
  };
  let queue = [],
    timers = [],
    nextId = 1;
  window.requestAnimationFrame = (cb) => {
    queue.push(cb);
    return queue.length;
  };
  window.cancelAnimationFrame = () => {};
  const timer =
    (repeat) =>
    (fn, ms, ...args) => {
      const id = nextId++;
      timers.push({ id, due: now + Math.max(0, +ms || 0), every: repeat ? Math.max(1, +ms || 0) : 0, fn, args });
      return id;
    };
  const clear = (id) => {
    timers = timers.filter((t) => t.id !== id);
  };
  window.setTimeout = timer(false);
  window.setInterval = timer(true);
  window.clearTimeout = clear;
  window.clearInterval = clear;
  const runTimers = () => {
    for (;;) {
      const due = timers.filter((t) => t.due <= now).sort((a, b) => a.due - b.due || a.id - b.id)[0];
      if (!due) return;
      if (due.every) due.due += due.every;
      else clear(due.id);
      if (typeof due.fn === 'function') due.fn(...due.args);
    }
  };
  // media follow the page's time only: nothing plays on its own (the renderer seeks each element every frame)
  HTMLMediaElement.prototype.play = function () {
    return Promise.resolve();
  };
  const still = (m) => {
    if (m instanceof HTMLMediaElement) {
      m.autoplay = false;
      if (!m.paused) m.pause();
    }
  };
  document.addEventListener('play', (e) => still(e.target), true);
  new MutationObserver((rs) => {
    for (const r of rs)
      for (const n of r.addedNodes) {
        if (n.nodeType !== 1) continue;
        still(n);
        if (n.querySelectorAll) for (const m of n.querySelectorAll('video, audio')) still(m);
      }
  }).observe(document, { childList: true, subtree: true });
  const settle = () => {
    for (const a of document.getAnimations()) {
      a.pause();
      a.currentTime = now;
    }
  };
  const advance = () => {
    frame++;
    if (frame > 0) {
      now = frame * step;
      runTimers();
      const cbs = queue;
      queue = [];
      for (const cb of cbs) cb(now);
    }
    settle();
  };
  // what the page reads: its parameters, its time and a hook called once the frame is set
  const handlers = [];
  const moga = {
    params: {},
    t: 0,
    frame: 0,
    fps: 30,
    duration: 0,
    mode: 'export',
    onFrame(cb) {
      if (typeof cb === 'function') handlers.push(cb);
    },
  };
  Object.defineProperty(window, 'moga', { value: moga, writable: false, configurable: false, enumerable: true });
  const fail = (what, e) => {
    console.error('moga: ' + what + ' failed: ' + ((e && e.stack) || e));
    shown = FAILED;
  };
  // A script the browser could not load at all: a name it has no address for, a module without what is imported from it,
  // a mistake in how it is written. The page goes on without it, so its picture lacks what the script draws. What the
  // page's own code meets as it runs is the page's affair.
  // A TypeError is known by the browser's words, as Chromium has these few for it: no stack is no sign, since the
  // browser's other work raises one without it too (a wasm file of the wrong type), and a page can turn stacks off.
  // import.meta.resolve, which a page calls, says the first without quotes.
  const refused =
    /^Failed to (resolve module specifier ['"]|parse import map: |fetch dynamically imported module: )|^Invalid attribute key "| is not a valid module type\.$/;
  // A SyntaxError has the same words from JSON.parse or eval, but then the page's call is in its stack. The calls this
  // script was run by are not the page's: one writes the page's document (runtime/page-document.ts).
  const calls = (e) => String(e.stack).match(/^\s+at .*/gm) || [];
  const writer = calls(new Error());
  // Where a mistake in a script is: its file, from the page's folder on, and the line. Nothing where the browser names no
  // file. The preview's page runs copies of the files (`blob:`), which it names itself (runtime/page-document.ts).
  const place = (at) => {
    if (!at || !/^(file|https?|blob):/.test(at.filename)) return '';
    const folder = new URL('.', document.baseURI).href;
    const file = at.filename.startsWith(folder) ? at.filename.slice(folder.length) : at.filename;
    // a name may hold a `%` that stands for itself, on which decodeURI throws
    return ` (${file.replace(/(%[\da-f]{2})+/gi, (coded) => new TextDecoder().decode(Uint8Array.from(coded.slice(1).split('%'), (h) => parseInt(h, 16))))}:${at.lineno})`;
  };
  const unloaded = (e, at) => {
    if (broken) return;
    if (e instanceof TypeError ? !refused.test(e.message) : !(e instanceof SyntaxError) || calls(e).some((c) => !writer.includes(c))) return;
    broken = e;
    // the browser gives a script it cannot read no stack, which would name it
    fail('loading a script', e instanceof SyntaxError ? `${e.name}: ${e.message}${place(at)}` : e);
  };
  // A script or a module it imports that did not come, or came as something else than JavaScript (a .ts file): only its
  // element is told, and not why. The browser's console is, which the CEF renderer adds to these words.
  const missed = (script) => {
    if (broken) return;
    broken = script;
    fail('loading a script', (script.src || 'a module it imports') + ' did not load');
  };
  window.addEventListener('error', (e) => (e.target instanceof HTMLScriptElement ? missed(e.target) : unloaded(e.error, e)), true);
  window.addEventListener('unhandledrejection', (e) => unloaded(e.reason), true);
  const apply = (s) => {
    const root = document.documentElement;
    for (const [k, v] of Object.entries(s.css || {})) root.style.setProperty('--' + k, v);
    moga.params = s.params || {};
    moga.fps = 1000 / step;
    moga.duration = +s.duration || 0;
    moga.mode = s.mode === 'preview' ? 'preview' : 'export';
  };
  // videos that have seeked once (see `fin` below)
  const warm = new WeakSet();
  // each media element at the page's time: paused there, and loaded
  const media = () => {
    const t = now / 1000,
      out = [];
    for (const m of document.querySelectorAll('video, audio')) {
      if (!m.paused) m.pause();
      if (m.readyState >= 1 && Math.abs(m.currentTime - t) < 0.0005 && !m.seeking && (m.tagName !== 'VIDEO' || warm.has(m))) {
        if (m.readyState < 2) out.push(new Promise((r) => m.addEventListener('loadeddata', r, { once: true })));
        continue;
      }
      out.push(
        new Promise((r, no) => {
          const go = () => {
            // a video's new picture reaches the page a little after `seeked`: wait for it to be presented (or, when the
            // seek stays on the picture already shown and none comes, a moment)
            let seeked = false,
              shown = m.tagName !== 'VIDEO' || !m.requestVideoFrameCallback;
            let done = false;
            const fin = () => {
              if (done || !seeked || !shown) return;
              done = true;
              // a video's first seek is presented but can miss the page's paint (a page just loaded, or loaded again to go
              // back in time: under load the frame showing the marker showed no video); from its second on, the
              // picture comes with the paint. So a video seeks twice the first time.
              if (m.tagName === 'VIDEO' && !warm.has(m)) {
                warm.add(m);
                go();
              } else r();
            };
            // a picture presented before the seek is done (one the page played to as it loaded) is not the one asked for
            const presented = (_, md) => {
              if (seeked && md.mediaTime <= t + 0.001) {
                shown = true;
                fin();
              } else if (!shown) m.requestVideoFrameCallback(presented);
            };
            if (!shown) m.requestVideoFrameCallback(presented);
            m.addEventListener(
              'seeked',
              () => {
                seeked = true;
                if (!shown)
                  realTimeout(() => {
                    shown = true;
                    fin();
                  }, 300);
                fin();
              },
              { once: true },
            );
            m.addEventListener('error', () => no(new Error((m.currentSrc || 'a media element') + ' did not load')), { once: true });
            m.currentTime = Math.min(t, Number.isFinite(m.duration) ? m.duration : t);
          };
          if (m.readyState >= 1) go();
          else m.addEventListener('loadedmetadata', go, { once: true });
        }),
      );
    }
    return out;
  };
  // the frame asked for: the clock to it (stepped, or `seek` when the page has one), then its parameters and media,
  // then onFrame; the marker shows it only once everything it waits for has settled
  const reach = () => {
    drawn = asked;
    if (state) {
      apply(state);
    }
    if (frame !== target) {
      if (typeof window.seek === 'function') {
        frame = target;
        now = frame * step;
        settle();
        try {
          window.seek(now / 1000);
        } catch (e) {
          fail('seek', e);
          return;
        }
      } else {
        while (frame < target) advance();
      }
    }
    moga.t = now / 1000;
    moga.frame = frame;
    const waits = media();
    for (const cb of handlers) {
      try {
        const r = cb(moga.t, moga.params);
        if (r && typeof r.then === 'function') waits.push(r);
      } catch (e) {
        fail('moga.onFrame', e);
        return;
      }
    }
    if (!waits.length) {
      shown = frame + 1;
      return;
    }
    // a number no other wait had: the timer below outlives its frame, and is not to call a later one late
    const mine = (waiting = ++asks),
      at = frame;
    shown = 0;
    if (state && state.limit > 0)
      realTimeout(() => {
        if (waiting === mine) {
          waiting = 0;
          console.error('moga: frame ' + at + ': moga.onFrame or a video did not settle in ' + state.limit + ' ms');
          shown = LATE;
        }
      }, state.limit);
    Promise.all(waits).then(
      () => {
        if (waiting === mine) {
          waiting = 0;
          shown = at + 1;
          unseen = true;
        }
      },
      (e) => {
        if (waiting === mine) {
          waiting = 0;
          fail('moga.onFrame', e);
        }
      },
    );
  };
  // the frame shown is in the cells' green, the ask it is of in their red, and whether the page has a WebGL context in
  // their blue
  // the marker lives in a closed shadow root under an element of its own, so the page's CSS cannot reach its cells
  let cells = null;
  const mark = (v, of) => {
    if (!cells) {
      if (!document.body) return;
      const host = document.createElement('moga-frame');
      host.style.cssText =
        'all:initial!important;position:fixed!important;left:0!important;bottom:0!important;width:64px!important;height:4px!important;z-index:2147483647!important;display:block!important;pointer-events:none!important;margin:0!important;padding:0!important;transform:none!important;opacity:1!important;filter:none!important';
      const root = host.attachShadow({ mode: 'closed' });
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;width:64px;height:4px';
      cells = [];
      for (let i = 0; i < 16; i++) {
        const c = document.createElement('div');
        c.style.cssText = 'width:4px;height:4px;flex:none';
        row.appendChild(c);
        cells.push(c);
      }
      root.appendChild(row);
      document.documentElement.appendChild(host);
      // a page that reaches past its own edge gets no scrollbars: they would be in the picture, and the one along the
      // bottom lies over the marker (#2416)
      const bare = new CSSStyleSheet();
      bare.replaceSync('html{scrollbar-width:none!important}');
      document.adoptedStyleSheets.push(bare);
    }
    for (let i = 0; i < 16; i++)
      cells[i].style.background = 'rgb(' + ((of >> (15 - i)) & 1) * 255 + ' ' + ((v >> (15 - i)) & 1) * 255 + ' ' + (contexts.length ? 255 : 0) + ')';
  };
  const says = () => (gone ? LOST : broken ? FAILED : ready ? shown : 0);
  window.__moga = {
    goto(n, fps, s, of) {
      if (fps > 0) step = 1000 / fps;
      target = n;
      state = s || null;
      asked = of || 0;
      dirty = true;
      // said before this ask, it may have been taken for the document before this one
      if (gone) say('moga:lost ' + asked);
      if (shown === FAILED || shown === LATE) shown = 0;
    },
    frame: () => frame,
    // what the marker shows: the frame shown plus one, 0 while loading or working, FAILED, LATE or LOST (a page drawn by
    // HTML-in-Canvas reads it here rather than from its pixels)
    shown: () => says(),
    whole,
    // asked by the CEF renderer once it has a picture of a page with a WebGL context
    held: (of) => say('moga:held ' + of + ' ' + (whole() ? 1 : 0)),
    live: () => alive,
  };
  // a frame a promise finished is shown for one tick before a newer one starts, so a page slower than the frames asked
  // of it still shows each it finishes
  let unseen = false;
  const tick = () => {
    if (unseen) unseen = false;
    else if (ready && dirty && !waiting) {
      dirty = false;
      reach();
    }
    mark(says(), drawn);
    realRAF(tick);
  };
  realRAF(tick);
  document.fonts.ready.then(() => {
    ready = true;
    // the renderer goes back in time by seeking such a page, not reloading it
    if (typeof window.seek === 'function') say('moga:seeks');
  });
})();
