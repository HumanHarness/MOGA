// What a page draws in one place at the frame it shows (docs/decisions/html-pages.md#picking-what-a-page-draws): its
// HTML and SVG elements, the objects of its three.js scenes, and the lines of code that drew on its 2D canvases. Run
// after the clock shim (shim.js), before the page's own scripts, and only in a page opened to be asked: a page that is
// drawn or kept never has it, so nothing here can change a picture or its name.
// A point on nothing but the page's background has no part.
//   __moga.parts([x, y, w, h]) → { parts: [{ is, name, what?, text?, at?, draws?, box }…], more? } in the page's pixels
// A box with no size is a point.
(() => {
  const clock = window.__moga;
  if (!clock || clock.parts) return;
  const MOST = 12;
  // the browser's own, as a page may put its own in their place
  const say = console.debug.bind(console),
    json = JSON.stringify;
  /** An object counts as in the area with this share of its box inside. */
  const SHARE = 0.6;
  /** What covers this share of the page is its background: named only where nothing else is. */
  const GROUND = 0.9;
  const FAINT = 0.05;

  // --- where in the page's code ---------------------------------------------------------------------------------
  const LIBRARY = /(^|\/)three(\.[\w-]+)*\.js|\/examples\/jsm\/|\/three\/addons\/|\/node_modules\/|^moga:/;
  // where the page runs copies of its files, the name of each (runtime/page-document.ts)
  const named = window.__mogaNamed ?? ((at) => at);
  /** The page's own lines on the stack, the innermost first, as `file:line function`. */
  const lines = () => {
    const deep = Error.stackTraceLimit;
    Error.stackTraceLimit = 24;
    const stack = String(new Error().stack);
    Error.stackTraceLimit = deep;
    const out = [];
    for (const row of stack.split('\n').slice(1)) {
      const m = /^\s+at (?:(?:async )?(?:new )?(.*?) \()?(.*?):(\d+):\d+\)?$/.exec(row);
      const file = m && named(m[2]);
      if (!file || LIBRARY.test(file) || file === '<anonymous>') continue;
      const name = (m[1] || '').replace(/^(Object|Window|window|global)\./, '').replace(/^.*<anonymous>$/, '');
      out.push(`${file}:${m[3]}${name ? ` ${name}` : ''}`);
      if (out.length === 3) break;
    }
    return out;
  };
  /** An address as the page would write it. */
  const shortened = (at) => {
    const folder = new URL('.', document.baseURI).href;
    return at.startsWith(folder) ? at.slice(folder.length) : at;
  };

  // --- 2D canvases ----------------------------------------------------------------------------------------------
  // What each draw covered and who called it, for the frame a page is asked for and what it drew as it loaded: the
  // frames stepped through on the way are not looked at, so getting there costs nothing.
  let wanted = -1;
  const goto = clock.goto;
  clock.goto = (n, ...rest) => {
    wanted = n;
    return goto(n, ...rest);
  };
  /** Whether the page is on its way to the frame asked for: nobody sees or asks about the frames between. */
  const passing = () => clock.frame() > 0 && clock.frame() < wanted;
  const logs = new WeakMap();
  const MAX_DRAWS = 20_000;
  const log = (ctx, box, text, hollow = false) => {
    const now = clock.frame();
    if (ctx.globalAlpha < FAINT) return;
    let l = logs.get(ctx.canvas);
    if (!l || l.frame !== now) logs.set(ctx.canvas, (l = { frame: now, draws: [] }));
    if (l.draws.length >= MAX_DRAWS) return;
    const m = ctx.getTransform();
    const xs = [],
      ys = [];
    for (const [x, y] of [
      [box[0], box[1]],
      [box[2], box[1]],
      [box[2], box[3]],
      [box[0], box[3]],
    ]) {
      xs.push(m.a * x + m.c * y + m.e);
      ys.push(m.b * x + m.d * y + m.f);
    }
    const b = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    if (b.every(Number.isFinite)) l.draws.push({ b, text, hollow, at: lines() });
  };
  /** Calls `before` before the page's own call. What a frame on the way draws is not looked at; a path made there
   * (`always`) may still be drawn at the frame asked for. */
  const wrap = (proto, name, before, always = proto === window.Path2D?.prototype) => {
    const real = proto && proto[name];
    if (typeof real !== 'function') return;
    proto[name] = function (...a) {
      try {
        if (always || !passing()) before(this, a);
      } catch {
        // the page's own call says what is wrong with it
      }
      return real.apply(this, a);
    };
  };
  // the path a context holds, as the box around its points: a curve stays inside its control points
  const paths = new WeakMap();
  const grow = (b, x, y) => {
    b[0] = Math.min(b[0], x);
    b[1] = Math.min(b[1], y);
    b[2] = Math.max(b[2], x);
    b[3] = Math.max(b[3], y);
  };
  const empty = () => [Infinity, Infinity, -Infinity, -Infinity];
  const POINTS = {
    moveTo: (a) => [a[0], a[1]],
    lineTo: (a) => [a[0], a[1]],
    quadraticCurveTo: (a) => a.slice(0, 4),
    bezierCurveTo: (a) => a.slice(0, 6),
    arcTo: (a) => a.slice(0, 4),
    rect: (a) => [a[0], a[1], a[0] + a[2], a[1] + a[3]],
    roundRect: (a) => [a[0], a[1], a[0] + a[2], a[1] + a[3]],
    arc: (a) => [a[0] - a[2], a[1] - a[2], a[0] + a[2], a[1] + a[2]],
    ellipse: (a) => {
      const r = Math.max(a[2], a[3]);
      return [a[0] - r, a[1] - r, a[0] + r, a[1] + r];
    },
  };
  for (const proto of [window.CanvasRenderingContext2D?.prototype, window.OffscreenCanvasRenderingContext2D?.prototype, window.Path2D?.prototype]) {
    if (!proto) continue;
    for (const [name, of] of Object.entries(POINTS))
      wrap(proto, name, (ctx, a) => {
        // points already in a context's path stay where the transform put them: kept in the canvas's pixels
        const m = ctx.getTransform?.();
        let b = paths.get(ctx);
        if (!b) paths.set(ctx, (b = empty()));
        const p = of(a.map(Number));
        const corners = name === 'moveTo' || name === 'lineTo' || /Curve|arcTo/.test(name) ? p : [p[0], p[1], p[2], p[1], p[2], p[3], p[0], p[3]];
        for (let i = 0; i + 1 < corners.length; i += 2) {
          const [x, y] = [corners[i], corners[i + 1]];
          if (m) grow(b, m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f);
          else grow(b, x, y);
        }
      });
    if (!('fillRect' in proto)) {
      wrap(proto, 'addPath', (path, a) => {
        const from = paths.get(a[0]);
        if (!from || from[0] > from[2]) return;
        let b = paths.get(path);
        if (!b) paths.set(path, (b = empty()));
        grow(b, from[0], from[1]);
        grow(b, from[2], from[3]);
      });
      continue;
    }
    const back = (ctx, b) => {
      // from the canvas's pixels to the context's own, which `log` takes them from again
      const i = ctx.getTransform().inverse();
      const out = empty();
      for (const [x, y] of [
        [b[0], b[1]],
        [b[2], b[1]],
        [b[2], b[3]],
        [b[0], b[3]],
      ])
        grow(out, i.a * x + i.c * y + i.e, i.b * x + i.d * y + i.f);
      return out;
    };
    wrap(proto, 'beginPath', (ctx) => paths.delete(ctx), true);
    const drawn = (ctx, a, wide, hollow) => {
      const own = window.Path2D && a[0] instanceof Path2D;
      const b = paths.get(own ? a[0] : ctx);
      if (!b || b[0] > b[2]) return;
      const [x0, y0, x1, y1] = own ? b : back(ctx, b);
      log(ctx, [x0 - wide, y0 - wide, x1 + wide, y1 + wide], undefined, hollow && Math.min(x1 - x0, y1 - y0) > wide * 4);
    };
    wrap(proto, 'fill', (ctx, a) => drawn(ctx, a, 0, false));
    wrap(proto, 'stroke', (ctx, a) => drawn(ctx, a, ctx.lineWidth / 2, true));
    for (const name of ['fillRect', 'strokeRect'])
      wrap(proto, name, (ctx, a) => log(ctx, [a[0], a[1], a[0] + a[2], a[1] + a[3]], undefined, name === 'strokeRect'));
    for (const name of ['fillText', 'strokeText'])
      wrap(proto, name, (ctx, a) => {
        const m = ctx.measureText(a[0]);
        const [x, y] = [a[1], a[2]];
        log(ctx, [x - m.actualBoundingBoxLeft, y - m.actualBoundingBoxAscent, x + m.actualBoundingBoxRight, y + m.actualBoundingBoxDescent], String(a[0]));
      });
    wrap(proto, 'drawImage', (ctx, a) => {
      const from = a[0];
      const w = from.videoWidth || from.naturalWidth || from.displayWidth || +from.width || 0;
      const h = from.videoHeight || from.naturalHeight || from.displayHeight || +from.height || 0;
      log(ctx, a.length >= 9 ? [a[5], a[6], a[5] + a[7], a[6] + a[8]] : [a[1], a[2], a[1] + (a[3] ?? w), a[2] + (a[4] ?? h)]);
    });
  }

  // --- three.js -------------------------------------------------------------------------------------------------
  // three.js tells __THREE_DEVTOOLS__ of every scene it makes; a scene is told of each picture it is drawn for, with the
  // camera and where it goes.
  /** The scenes drawn to the page, each with its renderer and camera. */
  const scenes = new Map();
  /** The page's line that put an object in its scene. */
  const added = new WeakMap();
  /** Where it was added, or what holds it was. */
  const addedAt = (o) => {
    for (let q = o; q; q = q.parent) if (added.has(q)) return added.get(q);
  };
  const cubed = (target) => !!target && (target.isWebGLCubeRenderTarget || target.texture?.mapping === 306);
  const watch = (object) => {
    object.addEventListener?.('childadded', (e) => {
      const child = e.child;
      if (!child) return;
      const at = lines();
      if (at.length) added.set(child, at);
      watch(child);
    });
  };
  const observe = (e) => {
    const scene = e.detail;
    if (scene?.isWebGLRenderer) {
      // the page's own code moves its objects; drawing them in between changes none of them
      const { render } = scene;
      scene.render = function (...a) {
        if (!passing()) return render.apply(this, a);
      };
      return;
    }
    if (!scene?.isScene) return;
    watch(scene);
    let own = null;
    const seen = function (renderer, s, camera, target) {
      // the one drawn last is over the others: a film's titles over its world
      scenes.delete(scene);
      if (!cubed(target)) scenes.set(scene, { renderer, camera, frame: clock.frame() });
      return own?.call(this, renderer, s, camera, target);
    };
    const set = (v) => {
      own = v;
    };
    Object.defineProperty(scene, 'onBeforeRender', { configurable: true, get: () => seen, set });
  };
  const tools = (window.__THREE_DEVTOOLS__ ??= new EventTarget());
  tools.addEventListener('observe', observe);
  // No picture is wanted of this page, only where its objects are: stepping a heavy scene to a late second would spend
  // its time in the GPU (or in software, where there is none).
  for (const proto of [window.WebGLRenderingContext?.prototype, window.WebGL2RenderingContext?.prototype])
    for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements', 'blitFramebuffer'])
      if (proto && name in proto) proto[name] = () => {};

  const mul = (a, b) => {
    const out = Array.from({ length: 16 }, () => 0);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) out[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
    return out;
  };
  const through = (m, x, y, z) => [0, 1, 2, 3].map((r) => m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r]);
  const materials = (o) => (Array.isArray(o.material) ? o.material : [o.material]).filter(Boolean);
  /** Haze over what is behind it, which it does not hide: a glow, an atmosphere, dust. */
  const haze = (o) => materials(o).every((m) => m.transparent && m.depthWrite === false);
  /** The words drawn on a picture a 3D object wears: how a page writes a label in space. */
  const wordsOn = (o) => {
    const l = logs.get(materials(o)[0]?.map?.image);
    return l ? said([...new Set(l.draws.map((d) => d.text).filter(Boolean))].join(' ')) : '';
  };
  /** Whether it is something a person sees: not clear glass over everything, nor the inside of a sky. */
  const solid = (o) => materials(o).some((m) => m.visible !== false && !(m.transparent && m.opacity < FAINT) && m.side !== 1);
  const shape = (o) => {
    const g = o.geometry;
    const made = g?.parameters ? Object.values(g.parameters).filter((v) => typeof v === 'number') : [];
    const size = made.slice(0, 4).map((v) => +v.toFixed(3));
    const m = materials(o)[0];
    const colour = m?.color?.getHexString?.();
    return [
      o.type,
      g && g.type !== 'BufferGeometry' ? `${g.type}(${size.join(', ')})` : '',
      m ? `${m.type}${colour ? ` #${colour}` : ''}` : '',
      o.isInstancedMesh ? `${o.count} instances` : '',
    ]
      .filter(Boolean)
      .join(', ');
  };
  const pathOf = (o) => {
    const names = [];
    for (let q = o; q && !q.isScene; q = q.parent) names.unshift(q.name ? `"${q.name}"` : `children[${q.parent ? q.parent.children.indexOf(q) : 0}]`);
    return ['scene', ...names].join(' > ');
  };
  /** An object's box on the page, from its geometry's own box; null behind the camera or off the page. */
  const onPage = (o, view, r, camera) => {
    if (o.isSprite) return spriteOnPage(o, camera, r);
    const from = typeof o.computeBoundingBox === 'function' ? o : o.geometry;
    if (!from) return null;
    if (!from.boundingBox) from.computeBoundingBox();
    const b = from.boundingBox;
    if (!b) return null;
    const m = mul(view, o.matrixWorld.elements);
    const out = empty();
    for (const x of [b.min.x, b.max.x])
      for (const y of [b.min.y, b.max.y])
        for (const z of [b.min.z, b.max.z]) {
          const p = through(m, x, y, z);
          if (!(p[3] > 1e-6)) return null;
          grow(out, r.left + ((p[0] / p[3] + 1) / 2) * r.width, r.top + ((1 - p[1] / p[3]) / 2) * r.height);
        }
    return out.every(Number.isFinite) ? out : null;
  };
  /** A sprite faces the camera, around the point of it its centre says; one without size attenuation is as large however
   * far it is. */
  const spriteOnPage = (o, camera, r) => {
    const w = o.matrixWorld.elements,
      p = camera.projectionMatrix.elements;
    const eye = through(camera.matrixWorldInverse.elements, w[12], w[13], w[14]);
    const far = camera.isPerspectiveCamera && materials(o)[0]?.sizeAttenuation === false ? -eye[2] : 1;
    const wide = Math.hypot(w[0], w[1], w[2]) * far,
      high = Math.hypot(w[4], w[5], w[6]) * far;
    const out = empty();
    for (const x of [0, 1])
      for (const y of [0, 1]) {
        const q = through(p, eye[0] + (x - (o.center?.x ?? 0.5)) * wide, eye[1] + (y - (o.center?.y ?? 0.5)) * high, eye[2]);
        if (!(q[3] > 1e-6)) return null;
        grow(out, r.left + ((q[0] / q[3] + 1) / 2) * r.width, r.top + ((1 - q[1] / q[3]) / 2) * r.height);
      }
    return out.every(Number.isFinite) ? out : null;
  };
  /** The object in front at a point of the page, by three.js's own test on each mesh. */
  const inFront = (scene, camera, r, x, y) => {
    const nx = ((x - r.left) / r.width) * 2 - 1,
      ny = 1 - ((y - r.top) / r.height) * 2;
    // a ray from the eye through that point: the camera's own inverse, as three.js's Raycaster has it
    const inverse = camera.projectionMatrixInverse.elements;
    const point = (z) => {
      const p = through(inverse, nx, ny, z);
      const q = through(camera.matrixWorld.elements, p[0] / p[3], p[1] / p[3], p[2] / p[3]);
      return camera.position.clone().set(q[0], q[1], q[2]);
    };
    const near = point(-1),
      far = point(1);
    const direction = far.clone().sub(near).normalize();
    // three.js copies this ray into one of its own before it measures
    const caster = { ray: { origin: near, direction }, near: 0, far: Infinity, camera, params: { Mesh: {} } };
    const hits = [];
    scene.traverseVisible((o) => {
      if (!o.isMesh || !solid(o)) return;
      try {
        const got = [];
        o.raycast(caster, got);
        for (const h of got) hits.push(h);
      } catch {
        // another three.js, which asks more of the ray: its boxes say what is there
      }
    });
    hits.sort((a, b) => a.distance - b.distance);
    return (hits.find((h) => !haze(h.object)) ?? hits[0])?.object;
  };

  // --- the page as a tree of what it draws ----------------------------------------------------------------------
  // Each node: its box, whether it paints itself, and how to say it. One tree for elements, 3D objects and canvas draws.
  const union = (a, b) => (b ? (a ? [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])] : [...b]) : a);
  const rectOf = (r) => (r.width > 0 || r.height > 0 ? [r.left, r.top, r.right, r.bottom] : null);
  const clear = (c) => c === 'transparent' || /^rgba\(.*,\s*0\)$|\/\s*0\)$/.test(c);
  const REPLACED = /^(img|video|canvas|input|button|textarea|select|progress|meter|image|use|hr)$/;
  const SHAPES = /^(path|rect|circle|ellipse|line|polyline|polygon)$/;
  const paints = (el, s) => {
    const tag = el.localName;
    if (REPLACED.test(tag)) return true;
    if (SHAPES.test(tag)) return (s.fill !== 'none' && +s.fillOpacity > 0) || (s.stroke !== 'none' && parseFloat(s.strokeWidth) > 0);
    if (el instanceof SVGElement) return false;
    if (!clear(s.backgroundColor) || s.backgroundImage !== 'none' || s.boxShadow !== 'none') return true;
    if (['Top', 'Right', 'Bottom', 'Left'].some((e) => s[`border${e}Style`] !== 'none' && parseFloat(s[`border${e}Width`]) > 0 && !clear(s[`border${e}Color`])))
      return true;
    return ['::before', '::after'].some((p) => {
      const c = getComputedStyle(el, p).content;
      return c !== 'none' && c !== 'normal' && c !== '""';
    });
  };
  const said = (text) => {
    const t = text.replace(/\s+/g, ' ').trim();
    return t.length > 60 ? `${t.slice(0, 59)}…` : t;
  };
  const textIn = (el) => {
    const out = [];
    const nodes = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (out.length < 40 && nodes.nextNode()) if (!/^(script|style)$/i.test(nodes.currentNode.parentNode.localName)) out.push(nodes.currentNode.data.trim());
    return out.filter(Boolean).join(' ');
  };
  /** A selector that finds this element and no other. */
  const selector = (el) => {
    const root = el.getRootNode();
    const own = (e) => {
      if (e.id) return `${e.localName}#${CSS.escape(e.id)}`;
      const classes = [...e.classList].slice(0, 3).map((c) => `.${CSS.escape(c)}`);
      return e.localName + classes.join('');
    };
    const only = (s) => {
      const all = root.querySelectorAll(s);
      return all.length === 1 && all[0] === el;
    };
    let s = own(el);
    if (only(s)) return s;
    const nth = (e) => `${own(e)}:nth-child(${[...(e.parentNode?.children ?? [])].indexOf(e) + 1})`;
    s = nth(el);
    for (let e = el.parentElement; e && !only(s); e = e.parentElement) {
      const mine = `${own(e)} > ${s}`;
      s = only(mine) || e.id ? mine : `${nth(e)} > ${s}`;
      if (e.id) break;
    }
    return s;
  };
  const children = (el) => (el.shadowRoot ? [...el.shadowRoot.children] : []).concat([...el.children]);

  const threeIn = (canvas) => {
    const r = canvas.getBoundingClientRect();
    const mine = [...scenes].filter(([, s]) => s.renderer.domElement === canvas && s.camera?.projectionMatrix);
    const last = Math.max(...mine.map(([, s]) => s.frame));
    const shown = mine
      .filter(([, s]) => s.frame === last)
      .map(([scene, { camera }]) => {
        const view = mul(camera.projectionMatrix.elements, camera.matrixWorldInverse.elements);
        const node = (o) => {
          if (!o.visible || o.isLight || o.isCamera) return null;
          const inside = o.children.map(node).filter(Boolean);
          const draws = !!(o.isMesh || o.isPoints || o.isLine || o.isSprite) && solid(o);
          let box = null;
          if (draws)
            try {
              box = onPage(o, view, r, camera);
            } catch {
              // a geometry with no positions of its own
            }
          // points a shader places are all at the origin here: where they are seen is not known
          if (box && box[2] - box[0] < 0.5 && box[3] - box[1] < 0.5) box = null;
          const whole = inside.reduce((b, n) => union(b, n.box), box);
          return (
            whole && {
              box: whole,
              paints: !!box,
              inside,
              named: !!o.name,
              label: o.isSprite && !!wordsOn(o),
              object: o,
              say: () => ({ is: 'three', name: pathOf(o), what: shape(o), ...(wordsOn(o) ? { text: wordsOn(o) } : {}), at: addedAt(o) }),
            }
          );
        };
        const inside = scene.children.map(node).filter(Boolean);
        const under = (x, y) => {
          // a label lies over the world it names
          const label = inside.flatMap(flat).findLast((n) => n.label && holds(n.box, x, y));
          if (label) return label;
          const object = inFront(scene, camera, r, x, y);
          const find = (ns) => {
            for (const n of ns) {
              if (n.object === object) return n;
              const got = find(n.inside);
              if (got) return got;
            }
            return null;
          };
          return object ? find(inside) : null;
        };
        return { inside, under };
      });
    if (!shown.length) return null;
    return {
      inside: shown.flatMap((s) => s.inside),
      under: (x, y) => shown.reduceRight((found, s) => found ?? s.under(x, y), null),
    };
  };
  const drawnIn = (canvas) => {
    const l = logs.get(canvas);
    if (!l?.draws.length) return [];
    const r = canvas.getBoundingClientRect();
    const sx = r.width / canvas.width,
      sy = r.height / canvas.height;
    // what one call of the page's drew, whichever of its helper's lines did: the helper's caller is what tells two
    // things apart. A box for each time it was called, as a loop draws many with one line
    const calls = new Map();
    let last = null,
      order = 0;
    for (const d of l.draws) {
      const who = (d.at.length > 1 ? d.at.slice(1) : d.at).join('|');
      const box = [r.left + d.b[0] * sx, r.top + d.b[1] * sy, r.left + d.b[2] * sx, r.top + d.b[3] * sy];
      // its own line first, then its helper's
      const call = calls.get(who) ?? calls.set(who, { lines: new Set(d.at.slice(1, 2)), nodes: [] }).get(who);
      for (const at of d.at.slice(0, 2)) call.lines.add(at);
      // a draw on what the same call just drew is the same thing: a card, then its words
      const same = last && last.call === call && d.at.length > 1 && touches(last.box, box);
      if (same) {
        last.box = union(last.box, box);
        last.hollow &&= d.hollow;
        last.order = order++;
        if (d.text) last.texts.push(d.text);
        continue;
      }
      last = { call, box, hollow: d.hollow, order: order++, texts: d.text ? [d.text] : [] };
      call.nodes.push(last);
    }
    return [...calls.values()].flatMap((call) =>
      call.nodes.map((n) => ({
        box: n.box,
        paints: true,
        inside: [],
        hollow: n.hollow,
        order: n.order,
        call,
        say: () => ({ is: 'canvas', name: selector(canvas), ...(n.texts.length ? { text: said(n.texts.join(' ')) } : {}), at: [...call.lines].slice(0, 6) }),
      })),
    );
  };
  const touches = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

  const elementNode = (el, opacity) => {
    const tag = el.localName;
    if (/^(script|style|head|link|meta|template|noscript|defs|title|moga-frame|clippath|mask|symbol)$/i.test(tag)) return null;
    const s = getComputedStyle(el);
    if (s.display === 'none') return null;
    const seen = opacity * +s.opacity;
    if (seen < FAINT) return null;
    const inside = children(el)
      .map((c) => elementNode(c, seen))
      .filter(Boolean);
    const shows = s.visibility !== 'hidden' && s.visibility !== 'collapse';
    let box = shows && paints(el, s) ? rectOf(el.getBoundingClientRect()) : null;
    let words = '';
    if (shows)
      for (const n of el.childNodes) {
        if (n.nodeType !== 3 || !n.data.trim() || clear(s.webkitTextFillColor || s.color)) continue;
        words += n.data;
        const range = document.createRange();
        range.selectNodeContents(n);
        box = union(box, rectOf(range.getBoundingClientRect()));
      }
    // gradient words are clear themselves, and seen through their background
    if (shows && !words && s.webkitBackgroundClip === 'text') words = el.textContent;
    const whole = inside.reduce((b, n) => union(b, n.box), box);
    if (!whole) return null;
    const node = {
      box: whole,
      paints: !!box,
      inside,
      named: !!el.id,
      el,
      say: () => {
        const text = said(words || textIn(el));
        return { is: 'html', name: selector(el), ...(text && !REPLACED.test(tag) ? { text } : {}) };
      },
    };
    if (tag === 'canvas') {
      const three = threeIn(el);
      node.inside = three ? three.inside : drawnIn(el);
      node.under = three?.under;
      // a canvas is the last thing to say of a place: what is drawn on it comes first
      node.canvas = true;
      node.say = () => ({ is: 'canvas', name: selector(el) });
    }
    return node;
  };

  const areaOf = (b) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
  const common = (a, b) => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
  const holds = (b, x, y) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];

  const ask = (area) => {
    const [x, y, w, h] = area;
    const cx = x + w / 2,
      cy = y + h / 2;
    const page = [0, 0, innerWidth, innerHeight - 4];
    const ground = (n) => areaOf(common(n.box, page)) >= GROUND * areaOf(page);
    const tree = document.body ? elementNode(document.body, 1) : null;
    if (!tree) return { parts: [] };
    const every = [];
    const walk = (n) => {
      every.push(n);
      n.inside.forEach(walk);
    };
    walk(tree);
    let found = [];
    if (w > 0 && h > 0) {
      const into = [x, y, x + w, y + h];
      const inside = (n) => {
        const own = Math.max(areaOf(n.box), 1e-6);
        // a line has no area: its length counts
        const thin = n.box[2] - n.box[0] < 1 || n.box[3] - n.box[1] < 1;
        const b = common(n.box, into);
        const share = thin
          ? Math.max(0, b[2] - b[0]) + Math.max(0, b[3] - b[1]) >= SHARE * (n.box[2] - n.box[0] + n.box[3] - n.box[1]) && b[2] >= b[0] && b[3] >= b[1]
          : areaOf(b) / own >= SHARE;
        return share && holds(into, (n.box[0] + n.box[2]) / 2, (n.box[1] + n.box[3]) / 2);
      };
      // the outermost thing the area holds: a card, not each of its words
      const pick = (n) => {
        if (!n.canvas && n !== tree && !ground(n) && inside(n)) {
          let one = n;
          while (!one.paints && !one.named && one.inside.length === 1 && !one.inside[0].canvas) one = one.inside[0];
          if (one.canvas) one.inside.forEach(pick);
          else found.push(one);
          return;
        }
        n.inside.forEach(pick);
        // a canvas nobody can look into, held whole
        if (n.canvas && !n.inside.length && !ground(n) && inside(n)) found.push(n);
      };
      pick(tree);
    }
    {
      // and what is under the point, or the area's middle, as an area inside one large thing holds no whole of it: the
      // one in front as the browser or three.js finds it, else the smallest there
      const sheet = new CSSStyleSheet();
      sheet.replaceSync('*{pointer-events:auto!important}');
      const was = document.adoptedStyleSheets;
      document.adoptedStyleSheets = [...was, sheet];
      const stack = document.elementsFromPoint(cx, cy);
      document.adoptedStyleSheets = was;
      const byElement = new Map(every.filter((n) => n.el).map((n) => [n.el, n]));
      let front = null;
      for (const el of stack) {
        const n = byElement.get(el);
        if (!n || n === tree) continue;
        if (n.canvas) front = n.under ? (n.under(cx, cy) ?? smallest(n.inside.flatMap(flat), cx, cy, ground)) : topmost(n.inside, cx, cy, ground);
        else if (n.paints && !ground(n)) front = n;
        if (front) break;
      }
      front ??= smallest(
        every.filter((n) => !n.canvas && n !== tree),
        cx,
        cy,
        ground,
      );
      if (front && !found.some((n) => flat(n).includes(front))) found.push(front);
      // under a point with nothing but the page's background there is no part: that is the page itself
      if (!found.length && w > 0 && h > 0) {
        const last = every.filter((n) => n.paints && holds(n.box, cx, cy)).at(-1);
        if (last) found = [last];
      }
    }
    // the best fit for the area first, as a circle drawn around one thing holds small ones too: how much of the two
    // together they share
    const fit = new Map(
      found.map((n) => {
        const shared = areaOf(common(n.box, [x, y, x + w, y + h]));
        return [n, shared / (areaOf(n.box) + w * h - shared || 1)];
      }),
    );
    found.sort((a, b) => fit.get(b) - fit.get(a) || areaOf(b.box) - areaOf(a.box));
    // many draws of one call are one part, with how many of them are here
    const parts = [],
      calls = new Map();
    for (const n of found) {
      const before = n.call && calls.get(n.call);
      if (before) {
        before.n++;
        before.box = union(before.box, n.box);
        continue;
      }
      const one = { node: n, n: 1, box: [...n.box] };
      if (n.call) calls.set(n.call, one);
      parts.push(one);
    }
    const r = (v) => Math.round(v * 10) / 10;
    return {
      parts: parts.slice(0, MOST).map(({ node, n, box }) => {
        const { at, ...of } = node.say();
        const of_ = node.call?.nodes.length ?? 0;
        return {
          ...of,
          ...(at?.length ? { at: at.map(shortened) } : {}),
          ...(of_ > 1 ? { draws: [n, of_] } : {}),
          box: [r(box[0]), r(box[1]), r(box[2] - box[0]), r(box[3] - box[1])],
        };
      }),
      ...(parts.length > MOST ? { more: parts.length - MOST } : {}),
    };
  };
  const flat = (n) => [n, ...n.inside.flatMap(flat)];
  const smallest = (nodes, x, y, ground) =>
    nodes.filter((n) => n.paints && !ground(n) && holds(n.box, x, y)).reduce((a, b) => (!a || areaOf(b.box) < areaOf(a.box) ? b : a), null);
  /** What was drawn last there. An outline is around the point, not on it. */
  const topmost = (nodes, x, y, ground) => {
    const there = nodes.filter((n) => !ground(n) && holds(n.box, x, y)).sort((a, b) => b.order - a.order);
    return there.find((n) => !n.hollow) ?? there[0];
  };
  clock.parts = ask;
  // for a renderer that hears the page by its console: which ask it is, then the answer or why there is none
  clock.tell = (of, area) => {
    let what;
    try {
      what = json(ask(area));
    } catch (e) {
      what = `failed ${e}`;
    }
    say(`moga:parts ${of} ${what}`);
  };
})();
