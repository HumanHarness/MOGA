// MOGA stage runtime: builds DOM from a compiled doc and paints any time t on demand.
// Protocol (shared with the promo render.cjs and the m3e-kit): window.ready, window.TOTAL, window.renderFrame(t).
// Extras: window.MOGA.load(doc, tokens), .setTheme(), .inspect(t) for render-level lint.
(function () {
  const { compile, layerProps, scenesAt, duration, clamp, contrast, isColor } = window.MG;
  const stage = document.getElementById('stage');
  let C = null,
    theme = 'light',
    nodes = new Map(),
    sceneEls = new Map(),
    lastT = 0;

  const eIO = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);

  function cssVars() {
    // expose colour tokens as CSS variables for components (m3e-kit consumes the same names)
    for (const [path, tok] of Object.entries(C.tokens)) {
      if (tok.type !== 'color') continue;
      stage.style.setProperty('--' + path.replace(/\./g, '-'), theme === 'dark' && tok.dark ? tok.dark : tok.value);
    }
  }

  function build() {
    stage.innerHTML = '';
    nodes = new Map();
    sceneEls = new Map();
    const { width, height } = C.meta;
    stage.style.width = width + 'px';
    stage.style.height = height + 'px';
    cssVars();
    for (const s of C.scenes) {
      const se = document.createElement('div');
      se.className = 'scene';
      se.dataset.scene = s.id;
      se.style.display = 'none';
      stage.appendChild(se);
      sceneEls.set(s.id, se);
      for (const l of s.layers) {
        let e;
        e = document.createElement('div');
        if (l.type === 'component') {
          e._c = document.createElement(l.props.tag || 'div');
          e.appendChild(e._c);
        }
        e.classList.add('layer', l.type);
        e.dataset.layer = l.id;
        if (l.type === 'image') {
          const img = document.createElement('img');
          img.src = l.props.src;
          e.appendChild(img);
        }
        se.appendChild(e);
        nodes.set(s.id + '/' + l.id, e);
      }
    }
  }

  function paintLayer(e, l, p, lt) {
    const bob = l.idle ? Math.sin(lt * Math.PI * 2 * 0.3 + l.id.length) * 6 : 0;
    const w = p.w || 0,
      h = p.h || 0;
    e.style.transform = `translate(${p.x}px,${p.y + bob}px) translate(-50%,-50%) rotate(${p.rotate || 0}deg) scale(${p.scale})`;
    e.style.opacity = clamp(p.opacity);
    e.style.display = p.opacity <= 0.001 || p.scale <= 0.001 ? 'none' : '';
    if (l.type === 'text') {
      e.textContent = p.text;
      e.style.fontSize = p.fontSize + 'px';
      e.style.fontWeight = p.fontWeight || 700;
      e.style.color = p.color;
      e.style.textAlign = p.align || 'center';
      if (w) {
        e.style.width = w + 'px';
        e.classList.toggle('wrap', !!p.wrap);
      }
    } else if (l.type === 'rect' || l.type === 'image') {
      e.style.width = w + 'px';
      e.style.height = h + 'px';
      e.style.background = p.fill || 'transparent';
      e.style.borderRadius = (p.radius || 0) + 'px';
      if (p.shadow) e.style.boxShadow = '0 30px 80px -30px rgba(15,17,21,.35), 0 8px 24px -12px rgba(15,17,21,.18)';
    } else if (l.type === 'component') {
      const ce = e._c;
      for (const [k, v] of Object.entries(p.attrs || {})) ce.setAttribute(k, v);
      for (const k of Object.keys(p)) if (k.startsWith('attr:')) ce.setAttribute(k.slice(5), p[k]);
      if (ce.renderAt) ce.renderAt(lt);
    }
  }

  function renderFrame(t) {
    lastT = t;
    const live = scenesAt(C, t);
    const ids = new Set(live.map((x) => x.scene.id));
    for (const [id, se] of sceneEls) if (!ids.has(id)) se.style.display = 'none';
    live.forEach(({ scene, lt, pin, inType, pout, outType }) => {
      const se = sceneEls.get(scene.id);
      se.style.display = '';
      se.style.zIndex = scene.index;
      const W = C.meta.width;
      let tr = '',
        op = 1;
      const ki = eIO(pin),
        ko = eIO(pout);
      if (inType === 'fade') op = ki;
      if (inType === 'push') tr += `translateX(${(1 - ki) * W}px)`;
      if (inType === 'zoom') {
        tr += `scale(${0.92 + 0.08 * ki})`;
        op = ki;
      }
      if (outType === 'push') tr += `translateX(${-ko * W * 0.35}px)`;
      if (outType === 'zoom') tr += `scale(${1 + 0.12 * ko})`;
      se.style.transform = tr;
      se.style.opacity = op;
      se.style.background = scene.background
        ? window.MG.resolve(scene.background, C.tokens, theme)
        : window.MG.resolve(C.meta.background || '{color.surface}', C.tokens, theme);
      for (const l of scene.layers) paintLayer(nodes.get(scene.id + '/' + l.id), l, layerProps(l, lt, C, theme), lt);
    });
  }

  // Render-level checks the data linter cannot do: real text boxes, safe area, contrast against what is behind.
  function inspect(t) {
    renderFrame(t);
    const { width: W, height: H } = C.meta,
      sx = W * 0.05,
      sy = H * 0.05;
    const out = [];
    const sr = stage.getBoundingClientRect(),
      k = sr.width / W;
    for (const { scene, lt } of scenesAt(C, t)) {
      const bg = window.MG.resolve(scene.background || C.meta.background || '{color.surface}', C.tokens, theme);
      const rects = [],
        texts = [];
      for (const l of scene.layers) {
        const e = nodes.get(scene.id + '/' + l.id);
        if (e.style.display === 'none') continue;
        const r = e.getBoundingClientRect();
        const box = { x: (r.left - sr.left) / k, y: (r.top - sr.top) / k, w: r.width / k, h: r.height / k };
        const p = layerProps(l, lt, C, theme);
        const where = { scene: scene.id, layer: l.id, t: +t.toFixed(3) };
        if (p.opacity > 0.9 && !l.bleed && (box.x < sx - 1 || box.y < sy - 1 || box.x + box.w > W - sx + 1 || box.y + box.h > H - sy + 1))
          out.push({
            rule: 'layout/safe-area',
            severity: 'warn',
            ...where,
            box,
            message: `box ${box.x.toFixed(0)},${box.y.toFixed(0)} ${box.w.toFixed(0)}×${box.h.toFixed(0)} leaves the title-safe area`,
            fix: 'Move it inward or mark the layer "bleed": true if it is meant to run off-frame.',
          });
        if (l.type === 'text') {
          if (p.w && e.scrollWidth > e.clientWidth + 1)
            out.push({
              rule: 'layout/overflow',
              severity: 'error',
              ...where,
              message: `text needs ${e.scrollWidth}px, box is ${e.clientWidth}px`,
              fix: 'Widen the box, set "wrap": true, or shorten the copy.',
            });
          const cx = box.x + box.w / 2,
            cy = box.y + box.h / 2;
          const under = rects.filter((q) => cx >= q.box.x && cx <= q.box.x + q.box.w && cy >= q.box.y && cy <= q.box.y + q.box.h).pop();
          const behind = under ? under.fill : bg;
          if (isColor(p.color) && isColor(behind) && p.opacity > 0.9) {
            const c = contrast(p.color, behind);
            if (c < 4.5)
              out.push({
                rule: 'a11y/contrast',
                severity: 'warn',
                ...where,
                message: `contrast ${c.toFixed(2)}:1 (${p.color} on ${behind})`,
                fix: 'Use the matching on-* colour token for that surface.',
              });
          }
        }
        if (l.type === 'rect' && isColor(p.fill) && p.opacity > 0.9) rects.push({ box, fill: p.fill });
        if (l.type === 'text' && p.opacity > 0.5) {
          for (const o of texts) {
            const ix = Math.max(0, Math.min(box.x + box.w, o.box.x + o.box.w) - Math.max(box.x, o.box.x));
            const iy = Math.max(0, Math.min(box.y + box.h, o.box.y + o.box.h) - Math.max(box.y, o.box.y));
            if (ix * iy > 0.1 * Math.min(box.w * box.h, o.box.w * o.box.h))
              out.push({
                rule: 'layout/text-overlap',
                severity: 'error',
                ...where,
                message: `text overlaps "${o.id}"`,
                fix: 'Separate them in y, or stagger them in time so they are not both visible.',
              });
          }
          texts.push({ id: l.id, box });
        }
      }
    }
    return out;
  }

  async function load(doc, tokens) {
    C = compile(doc, tokens);
    theme = C.meta.theme || theme;
    build();
    window.TOTAL = duration(C);
    // fonts are bundled (fontsource) so frames match on every machine; preload every glyph the doc uses,
    // otherwise unicode-range chunks load lazily mid-render and frames differ run to run
    const text = C.scenes.flatMap((s) => s.layers.map((l) => String(l.props.text || '') + JSON.stringify(l.props.attrs || ''))).join('');
    await Promise.all(
      ['400', '500', '600', '700', '800'].flatMap((w) => [
        document.fonts.load(`${w} 40px Roboto`, text),
        document.fonts.load(`${w} 40px "Noto Sans SC"`, text),
      ]),
    );
    await document.fonts.ready;
    await Promise.all([...stage.querySelectorAll('img')].map((i) => i.decode().catch(() => {})));
    renderFrame(lastT);
  }
  function setTheme(th) {
    theme = th;
    cssVars();
    renderFrame(lastT);
  }

  window.renderFrame = renderFrame;
  window.MOGA = {
    load,
    setTheme,
    inspect,
    get compiled() {
      return C;
    },
    get theme() {
      return theme;
    },
  };

  // stand-alone mode: stage.html?composition=teaser | ?asset=botCard [&theme=dark]  (served by moga serve)
  const q = new URLSearchParams(location.search);
  window.ready = (async () => {
    const key = q.get('asset')
      ? 'asset=' + encodeURIComponent(q.get('asset'))
      : q.get('composition')
        ? 'composition=' + encodeURIComponent(q.get('composition'))
        : null;
    if (!key) return;
    const { doc, tokens } = await fetch('/api/stage?' + key).then((r) => r.json());
    if (q.get('theme')) doc.meta = { ...doc.meta, theme: q.get('theme') };
    await load(doc, tokens);
    if (q.get('t')) renderFrame(+q.get('t'));
  })();
})();
