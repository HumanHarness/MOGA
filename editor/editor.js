// MOGA Studio: a thin editor over the scene document. The document (JSON) is the only source of truth;
// every gesture here is a small JSON patch an agent could have written, and is saved back to disk.
(async function () {
  const $ = (s, r = document) => r.querySelector(s);
  const h = (tag, attrs = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'class') e.className = v; else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? '' : v); } for (const k of kids.flat()) if (k != null) e.append(k.nodeType ? k : String(k)); return e; };
  const S = { doc: null, tokens: null, C: null, t: 0, playing: false, sel: { scene: null, layer: null, seg: null }, undo: [], redo: [], issues: [], renderIssues: [], previewTheme: 'light', dirty: false };

  const [doc, tokens] = await Promise.all([fetch('/doc/doc.json').then(r => r.json()), fetch('/tokens.json').then(r => r.json())]);
  S.doc = doc; S.tokens = tokens;
  const frame = $('#stage');
  await new Promise(r => (frame.contentWindow && frame.contentWindow.MOGA ? r() : frame.addEventListener('load', r, { once: true })));
  const W = () => frame.contentWindow;

  // ---------------------------------------------------------------- model
  const flat = () => S.C.tokens;
  const sceneOf = (id) => S.doc.scenes.find(s => s.id === id);
  const layerOf = (sid, lid) => (sceneOf(sid) || { layers: [] }).layers.find(l => l.id === lid);
  const cLayer = (sid, lid) => S.C.scenes.find(s => s.id === sid).layers.find(l => l.id === lid);
  const total = () => window.MG.duration(S.C);
  const fps = () => S.C.meta.fps;

  async function commit(label, mutate, { history = true } = {}) {
    if (history) { S.undo.push(JSON.stringify(S.doc)); S.redo = []; if (S.undo.length > 200) S.undo.shift(); }
    S.dirty = true; $('#saveState').textContent = '保存中…';
    mutate && mutate(S.doc);
    await reload();
    save();
  }
  let saveTimer;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      const r = await fetch('/api/doc', { method: 'PUT', body: JSON.stringify(S.doc) });
      S.dirty = !r.ok; $('#saveState').textContent = r.ok ? '已保存' : '保存失败';
    }, 250);
  }
  async function reload() {
    S.C = window.MG.compile(S.doc, S.tokens);
    await W().MOGA.load({ ...S.doc, meta: { ...S.doc.meta, theme: S.previewTheme } }, S.tokens);
    S.issues = window.MG.lintDoc(S.C);
    seek(S.t, true);
    renderAll();
  }

  // ---------------------------------------------------------------- preview
  function fit() {
    const vp = $('#viewport'), { width, height } = S.C.meta;
    const box = $('#center').getBoundingClientRect();
    const k = Math.min((box.width - 32) / width, (box.height - 32) / height);
    vp.style.width = width * k + 'px'; vp.style.height = height * k + 'px';
    frame.style.width = width + 'px'; frame.style.height = height + 'px'; frame.style.transform = `scale(${k})`;
    S.k = k; drawSel();
  }
  function seek(t, quiet) {
    S.t = Math.max(0, Math.min(total() - 1 / fps(), t));
    W().renderFrame(S.t);
    $('#clock').textContent = S.t.toFixed(2) + ' s';
    $('#frame').textContent = 'f ' + Math.round(S.t * fps());
    const cur = S.C.scenes.find(s => S.t >= s.start && S.t < s.end);
    if (cur && cur.id !== S.focusScene && !quiet) { S.focusScene = cur.id; renderTimeline(); }
    if (!S.focusScene && cur) S.focusScene = cur.id;
    $('#playhead').style.left = 160 + x(S.t) + 'px';
    if (!S.playing) { S.renderIssues = W().MOGA.inspect(S.t); updateBadge(); }
    drawSel(); drawPins();
  }
  function drawSel() {
    const box = $('#sel');
    const { scene, layer } = S.sel;
    const e = scene && layer && W().document.querySelector(`[data-scene="${scene}"] [data-layer="${layer}"]`);
    if (!e || e.style.display === 'none' || e.closest('.scene').style.display === 'none') { box.style.display = 'none'; return; }
    const r = e.getBoundingClientRect();
    Object.assign(box.style, { display: 'block', left: r.left * S.k - 2 + 'px', top: r.top * S.k - 2 + 'px', width: r.width * S.k + 4 + 'px', height: r.height * S.k + 4 + 'px' });
  }
  function drawPins() {
    const pins = $('#pins'); pins.innerHTML = '';
    for (const n of S.doc.notes || []) {
      if (n.status === 'resolved' || Math.abs(n.t - S.t) > 0.75) continue;
      const e = n.layer && W().document.querySelector(`[data-scene="${n.scene}"] [data-layer="${n.layer}"]`);
      let px = 40, py = 40;
      if (e && e.style.display !== 'none') { const r = e.getBoundingClientRect(); px = (r.left + r.width / 2) * S.k; py = r.top * S.k; }
      pins.append(h('div', { class: 'pin', title: n.text }, '💬 ' + n.text));
      Object.assign(pins.lastChild.style, { left: px + 'px', top: py + 'px' });
    }
  }
  $('#viewport').addEventListener('pointerdown', (ev) => {
    const r = $('#viewport').getBoundingClientRect();
    const px = (ev.clientX - r.left) / S.k, py = (ev.clientY - r.top) / S.k;
    const hit = W().document.elementsFromPoint(px, py).map(e => e.closest('[data-layer]')).find(Boolean);
    if (hit) select(hit.closest('.scene').dataset.scene, hit.dataset.layer);
  });

  // ---------------------------------------------------------------- playback
  let raf, t0, s0;
  function play(on = !S.playing) {
    S.playing = on; $('#play').textContent = on ? '❚❚' : '▶';
    cancelAnimationFrame(raf);
    if (on) { t0 = performance.now(); s0 = S.t >= total() - 0.05 ? 0 : S.t; const step = (now) => { const t = s0 + (now - t0) / 1000; if (t >= total()) { seek(total()); play(false); return; } seek(t); raf = requestAnimationFrame(step); }; raf = requestAnimationFrame(step); }
    else seek(S.t);
  }
  $('#play').onclick = () => play();

  // ---------------------------------------------------------------- tree
  function renderTree() {
    const all = [...S.issues, ...S.renderIssues];
    const tree = $('#tree'); tree.innerHTML = '';
    for (const s of S.doc.scenes) {
      tree.append(h('div', { class: 'scene-h', onclick: () => { seek(s.start + 0.001); select(s.id, null); } }, s.id, h('span', { class: 'mono' }, `${s.start.toFixed(1)}–${s.end.toFixed(1)}`)));
      for (const l of s.layers) {
        const iss = all.filter(i => i.scene === s.id && i.layer === l.id);
        tree.append(h('div', { class: 'layer-i' + (S.sel.scene === s.id && S.sel.layer === l.id ? ' on' : ''), 'data-layer': l.id, onclick: () => select(s.id, l.id, true) },
          l.id, h('span', { class: 'k' }, l.use ? '◇ ' + l.use : (l.type || '')),
          iss.length ? h('span', { class: 'lint-dot' + (iss.some(i => i.severity === 'error') ? ' error' : ''), title: iss.map(i => i.message).join('\n') }) : null));
      }
    }
  }
  function select(scene, layer, jump) {
    S.sel = { scene, layer, seg: null }; S.focusScene = scene;
    if (jump) { const s = sceneOf(scene); if (S.t < s.start || S.t >= s.end) seek(s.start + (s.end - s.start) * 0.6); }
    renderAll();
  }

  // ---------------------------------------------------------------- inspector
  const tokensOfType = (type) => Object.entries(flat()).filter(([, v]) => v.type === type).map(([k]) => k);
  const motionTokens = () => tokensOfType('spring');
  const settleOf = (ref) => { const v = flat()[ref.slice(1, -1)]; return v ? window.MG.settleTime(v.value.stiffness, v.value.damping) : null; };
  function tokenTypeFor(prop, val) {
    if (typeof val === 'string' && val.startsWith('{')) { const t = flat()[val.slice(1, -1)]; return t && t.type; }
    if (/color|fill/i.test(prop)) return 'color';
    return null;
  }
  const RANGES = { x: [0, 1920], y: [0, 1080], w: [0, 1920], h: [0, 1080], opacity: [0, 1, 0.01], scale: [0, 2, 0.01], rotate: [-180, 180], fontSize: [8, 240], fontWeight: [100, 900, 100], radius: [0, 200], from: [-2000, 2000], to: [-2000, 2000] };
  function valueEditor(prop, val, onChange, opts = {}) {
    const tt = tokenTypeFor(prop, val);
    if (tt) {
      const sel = h('select', { 'aria-label': prop, onchange: (e) => onChange(e.target.value) },
        tokensOfType(tt).map(k => h('option', { value: `{${k}}`, selected: val === `{${k}}` }, k)));
      if (!String(val).startsWith('{')) sel.prepend(h('option', { value: val, selected: true }, `${val} (raw)`));
      return sel;
    }
    if (typeof val === 'number') {
      const [lo, hi, step] = RANGES[opts.rangeKey || prop] || [Math.min(0, val * 2), Math.max(1, val * 2), 1];
      const num = h('input', { type: 'number', value: +val.toFixed(3), step: step || 1, 'aria-label': prop, onchange: (e) => onChange(+e.target.value) });
      const rng = h('input', { type: 'range', min: lo, max: hi, step: step || 1, value: val, 'aria-label': prop + ' slider', oninput: (e) => { num.value = e.target.value; live(prop, +e.target.value, opts); }, onchange: (e) => onChange(+e.target.value) });
      return h('div', { class: 'num' }, rng, num);
    }
    if (typeof val === 'boolean') return h('input', { type: 'checkbox', checked: val, onchange: (e) => onChange(e.target.checked) });
    return h('input', { type: 'text', value: val ?? '', 'aria-label': prop, onchange: (e) => onChange(e.target.value) });
  }
  // live preview while dragging a slider: patch without history, commit on release
  let liveTimer;
  function live(prop, v, opts) { clearTimeout(liveTimer); liveTimer = setTimeout(() => { opts.live ? opts.live(v) : (layerOf(S.sel.scene, S.sel.layer).props[prop] = v); S.C = window.MG.compile(S.doc, S.tokens); W().MOGA.load({ ...S.doc, meta: { ...S.doc.meta, theme: S.previewTheme } }, S.tokens).then(() => seek(S.t, true)); }, 16); }

  function renderInspector() {
    const ins = $('#inspector'); ins.innerHTML = '';
    const { scene, layer } = S.sel;
    if (!scene) { ins.append(h('h3', {}, '文档'), h('div', { class: 'dim' }, `${S.doc.meta.title} · ${S.C.meta.width}×${S.C.meta.height} · ${fps()} fps${S.C.meta.bpm ? ' · ' + S.C.meta.bpm + ' BPM' : ''}`), h('p', { class: 'dim', style: 'margin-top:8px' }, '点预览或左侧图层开始调整。')); renderNotes(ins); return; }
    const s = sceneOf(scene);
    if (!layer) {
      ins.append(h('h3', {}, '场景 · ' + s.id));
      for (const k of ['start', 'end']) ins.append(h('div', { class: 'row' }, h('label', {}, k), valueEditor(k, s[k], v => commit(`scene ${k}`, () => { s[k] = v; }), { rangeKey: 'x' })));
      const tr = s.transition || { type: 'cut', dur: 0 };
      ins.append(h('div', { class: 'row' }, h('label', {}, '转场'), h('select', { 'aria-label': 'transition', onchange: e => commit('transition', () => { s.transition = { ...tr, type: e.target.value, dur: tr.dur || 0.4 }; }) }, ['cut', 'fade', 'push', 'zoom'].map(v => h('option', { value: v, selected: tr.type === v }, v)))));
      renderNotes(ins); return;
    }
    const raw = layerOf(scene, layer), cl = cLayer(scene, layer);
    ins.append(h('h3', {}, `图层 · ${raw.id}`), raw.use ? h('div', { style: 'margin-bottom:8px' }, h('span', { class: 'chip' }, '资产 ◇ ' + raw.use), h('span', { class: 'dim' }, '  带 · 的属性继承自资产')) : null);
    for (const [k, v] of Object.entries(cl.props)) {
      if (k === 'tag' || k === 'attrs' || k.startsWith('attr:')) continue;
      const own = raw.props && k in raw.props;
      ins.append(h('div', { class: 'row' }, h('label', { class: own ? '' : 'inherited', title: k }, k), valueEditor(k, v, nv => commit(`${layer}.${k}`, () => { raw.props = raw.props || {}; raw.props[k] = nv; }))));
    }
    if (cl.type === 'component') {
      const Comp = W().MG_COMPONENTS && W().MG_COMPONENTS[cl.props.tag];
      ins.append(h('h3', {}, `组件 · <${cl.props.tag}>`));
      for (const [k, spec] of Object.entries((Comp && Comp.schema) || {})) {
        if (spec.animatable) continue;
        const cur = (cl.props.attrs || {})[k] ?? spec.default;
        const ed = spec.type === 'enum' ? h('select', { 'aria-label': k, onchange: e => commit(k, () => { raw.props.attrs = { ...(raw.props.attrs || {}), [k]: e.target.value }; }) }, spec.values.map(v => h('option', { value: v, selected: v === cur }, v)))
          : valueEditor(k, cur, nv => commit(k, () => { raw.props.attrs = { ...(raw.props.attrs || {}), [k]: nv }; }));
        ins.append(h('div', { class: 'row' }, h('label', {}, k), ed));
      }
    }
    ins.append(h('div', { class: 'row' }, h('label', {}, 'idle 漂浮'), valueEditor('idle', !!raw.idle, v => commit('idle', () => { raw.idle = v || undefined; }))));

    ins.append(h('h3', {}, '动画'));
    const inherited = cl.anim.length - (raw.anim || []).length;
    if (inherited > 0) ins.append(h('div', { class: 'dim', style: 'margin-bottom:6px' }, `另有 ${inherited} 段来自资产 ${raw.use}`));
    (raw.anim || []).forEach((seg, j) => {
      const settle = settleOf(seg.ease || '{motion.spring.spatial.default}');
      const box = h('div', { class: 'anim' + (S.sel.seg === j ? ' on' : ''), 'data-seg': j },
        h('div', { class: 'hd' }, h('span', {}, seg.prop), h('span', { class: 'settle' }, settle != null ? `收敛 ${settle.toFixed(2)}s` : ''), h('button', { title: '删除', 'aria-label': 'delete segment', onclick: () => commit('del seg', () => raw.anim.splice(j, 1)) }, '✕')));
      for (const k of ['from', 'to']) if (k in seg || k === 'to') box.append(h('div', { class: 'row' }, h('label', {}, k), valueEditor(seg.prop, seg[k] ?? 0, nv => commit(`seg ${k}`, () => { seg[k] = nv; }), { rangeKey: RANGES[seg.prop] ? seg.prop : k, live: v => { seg[k] = v; } })));
      box.append(h('div', { class: 'row' }, h('label', {}, 'at (s)'), valueEditor('at', seg.at, nv => commit('seg at', () => { seg.at = snap(nv); }), { rangeKey: 'x', live: v => { seg.at = v; } })));
      box.append(h('div', { class: 'row' }, h('label', {}, 'spring'), h('select', { 'aria-label': 'ease', onchange: e => commit('seg ease', () => { seg.ease = e.target.value; }) },
        motionTokens().map(k => h('option', { value: `{${k}}`, selected: (seg.ease || '{motion.spring.spatial.default}') === `{${k}}` }, `${k.replace('motion.spring.', '')} · ${settleOf(`{${k}}`).toFixed(2)}s`)))));
      ins.append(box);
    });
    const animatable = Object.keys(cl.props).filter(k => typeof cl.props[k] === 'number' || k.startsWith('attr:'));
    const pick = h('select', { 'aria-label': 'new keyframe prop' }, animatable.map(k => h('option', { value: k }, k)));
    ins.append(h('div', { class: 'row' }, pick, h('button', { class: 'btn ghost', onclick: () => {
      const lt = +(S.t - s.start).toFixed(3), prop = pick.value;
      const cur = window.MG.layerProps(cl, lt, S.C)[prop];
      commit('add seg', () => { raw.anim = raw.anim || []; raw.anim.push({ prop, to: typeof cur === 'number' ? +cur.toFixed(2) : cur, at: snap(lt), ease: '{motion.spring.spatial.default}' }); });
    } }, '+ 在播放头加关键段')));
    renderNotes(ins);
  }
  function renderNotes(ins) {
    ins.append(h('h3', {}, '评审备注 (HITL)'));
    const ta = h('textarea', { rows: 2, placeholder: `在 ${S.t.toFixed(2)}s${S.sel.layer ? ' · ' + S.sel.layer : ''} 留一条修改意见`, 'aria-label': 'note' });
    ins.append(ta, h('div', { style: 'display:flex;gap:6px;margin:6px 0 10px' }, h('button', { class: 'btn', onclick: () => { if (!ta.value.trim()) return; commit('note', d => { d.notes = d.notes || []; d.notes.push({ id: 'n' + Date.now().toString(36), t: +S.t.toFixed(3), scene: S.sel.scene || S.focusScene, layer: S.sel.layer || undefined, text: ta.value.trim(), author: 'human', status: 'open' }); }); } }, '添加备注')));
    for (const n of S.doc.notes || []) ins.append(h('div', { class: 'issue', style: n.status === 'resolved' ? 'opacity:.5' : '', onclick: () => { seek(n.t); if (n.layer) select(n.scene, n.layer); } },
      h('b', {}, `${n.t.toFixed(2)}s ${n.layer || n.scene || ''}`), h('div', {}, n.text), h('div', { class: 'fix' }, `${n.author} · ${n.status}`)));
  }

  // ---------------------------------------------------------------- timeline
  const tw = () => $('#timeline').clientWidth - 160 - 16;
  const x = (t) => (t / total()) * tw();
  const tAt = (px) => (px / tw()) * total();
  const beat = () => (S.C.meta.bpm ? 60 / S.C.meta.bpm : 0.5);
  function snap(t, toBeat) { const g = toBeat ? beat() : 1 / fps(); return +(Math.round(t / g) * g).toFixed(3); }

  function renderTimeline() {
    const ruler = $('#ruler'); ruler.innerHTML = '';
    const b = beat();
    for (let i = 0, t = 0; t <= total() + 1e-6; i++, t = i * b) {
      const bar = S.C.meta.bpm ? i % 4 === 0 : i % 2 === 0;
      ruler.append(h('div', { class: 'tick' + (bar ? ' bar' : ''), style: `left:${x(t)}px;${bar ? '' : 'top:14px'}` }, bar ? h('span', {}, S.C.meta.bpm ? `${i / 4 + 1}` : t.toFixed(1)) : null));
    }
    for (const n of S.doc.notes || []) if (n.status !== 'resolved') ruler.append(h('div', { class: 'nmark', title: n.text, style: `left:${x(n.t)}px` }));
    const tracks = $('#tracks'); tracks.innerHTML = '';
    const sc = h('div', { class: 'track scenes' }, h('div', { class: 'name' }, '场景'));
    for (const s of S.C.scenes) {
      const d = s.transition && s.transition.type !== 'cut' ? s.transition.dur : 0;
      sc.append(h('div', { class: 'sblock' + (S.focusScene === s.id ? ' on' : ''), style: `left:${x(s.start)}px;width:${x(s.end) - x(s.start) - 2}px`, onclick: () => { seek(s.start + 0.001); select(s.id, null); } },
        d ? h('div', { class: 'tr', style: `width:${x(d)}px`, title: s.transition.type }) : null, h('span', { style: 'position:relative' }, `${s.id}${d ? ' · ' + s.transition.type : ''}`)));
    }
    tracks.append(sc);
    const s = S.C.scenes.find(q => q.id === S.focusScene) || S.C.scenes[0];
    const all = [...S.issues, ...S.renderIssues];
    for (const l of s.layers) {
      const tr = h('div', { class: 'track', 'data-layer': l.id }, h('div', { class: 'name', style: S.sel.layer === l.id ? 'color:var(--accent);font-weight:600' : '', onclick: () => select(s.id, l.id) }, l.id));
      const rawLen = (layerOf(s.id, l.id).anim || []).length, inh = l.anim.length - rawLen;
      // pack overlapping segments into lanes so every bar stays grabbable
      const lanes = [], laneOf = l.anim.map((seg) => {
        const a = seg.at, b = seg.at + (settleOf(seg.ease || '{motion.spring.spatial.default}') || 0.3);
        let k = lanes.findIndex(end => end <= a + 1e-6); if (k < 0) { k = lanes.length; lanes.push(0); }
        lanes[k] = b; return k;
      });
      tr.style.height = 26 + Math.max(0, lanes.length - 1) * 18 + 'px';
      l.anim.forEach((seg, j) => {
        const e = h('div', { class: 'segm' + (S.sel.layer === l.id && S.sel.seg === j - inh ? ' on' : ''), title: `${seg.prop} → ${seg.to} @${seg.at}s (${seg.ease || ''})` }, seg.prop);
        const len = (settleOf(seg.ease || '{motion.spring.spatial.default}') || 0.3);
        Object.assign(e.style, { left: x(s.start + seg.at) + 'px', width: Math.max(8, x(len)) + 'px', top: 5 + laneOf[j] * 18 + 'px', opacity: j < inh ? 0.55 : 1 });
        if (j >= inh) dragSeg(e, s, l.id, j - inh);
        tr.append(e);
      });
      for (const i of all.filter(i => i.layer === l.id && i.scene === s.id && i.t != null)) tr.append(h('div', { class: 'lmark ' + i.severity, title: i.message, style: `left:${x(i.t)}px` }));
      tracks.append(tr);
    }
    $('#playhead').style.left = 160 + x(S.t) + 'px';
  }
  function dragSeg(e, s, lid, j) {
    e.addEventListener('pointerdown', (ev) => {
      ev.stopPropagation(); e.setPointerCapture(ev.pointerId);
      const raw = layerOf(s.id, lid), seg = raw.anim[j], a0 = seg.at, x0 = ev.clientX, before = JSON.stringify(S.doc);
      S.sel = { scene: s.id, layer: lid, seg: j };
      const mv = (m) => { seg.at = Math.max(0, snap(a0 + tAt(m.clientX - x0), m.shiftKey)); e.style.left = x(s.start + seg.at) + 'px'; live('at', seg.at, { live: () => {} }); };
      const up = () => { e.removeEventListener('pointermove', mv); e.removeEventListener('pointerup', up); S.undo.push(before); commit('drag seg', null, { history: false }); };
      e.addEventListener('pointermove', mv); e.addEventListener('pointerup', up);
    });
  }
  $('#ruler').addEventListener('pointerdown', (ev) => {
    const r = $('#ruler').getBoundingClientRect();
    const go = (m) => seek(tAt(m.clientX - r.left));
    go(ev); const up = () => { removeEventListener('pointermove', go); removeEventListener('pointerup', up); renderAll(); };
    addEventListener('pointermove', go); addEventListener('pointerup', up);
  });

  // ---------------------------------------------------------------- lint UI
  function updateBadge() {
    const all = [...S.issues, ...S.renderIssues];
    const e = all.filter(i => i.severity === 'error').length, w = all.length - e;
    const b = $('#lintBadge'); b.className = 'badge ' + (e ? 'err' : w ? 'warn' : 'ok');
    b.textContent = e || w ? `lint ${e} 错 · ${w} 警` : 'lint ✓';
    if (!$('#lintPanel').hidden) renderLint();
    if (!S.playing) renderTree();
  }
  function renderLint() {
    const p = $('#lintPanel'); p.innerHTML = '';
    const all = [...S.issues, ...S.renderIssues];
    p.append(h('h3', {}, `场景 lint · ${all.length} 条`));
    if (!all.length) p.append(h('div', { class: 'dim' }, '没有问题。'));
    for (const i of all) p.append(h('div', { class: 'issue ' + i.severity, onclick: () => { if (i.t != null) seek(i.t); if (i.layer) select(i.scene, i.layer); } }, h('b', {}, i.rule), ' ', [i.scene, i.layer].filter(Boolean).join('/'), h('div', {}, i.message), h('div', { class: 'fix' }, '→ ' + i.fix)));
  }
  $('#lintBadge').onclick = () => { $('#lintPanel').hidden = !$('#lintPanel').hidden; renderLint(); };

  // ---------------------------------------------------------------- chrome
  function renderAll() { renderTree(); renderInspector(); renderTimeline(); updateBadge(); drawSel(); }
  $('#previewTheme').addEventListener('click', (e) => {
    const v = e.target.dataset.v; if (!v) return; S.previewTheme = v;
    [...$('#previewTheme').children].forEach(b => b.classList.toggle('on', b.dataset.v === v));
    W().MOGA.setTheme(v); seek(S.t);
  });
  $('#uiTheme').onclick = () => { const r = document.documentElement; r.dataset.theme = r.dataset.theme === 'dark' ? 'light' : 'dark'; };
  addEventListener('keydown', (e) => {
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
    if (e.code === 'Space') { e.preventDefault(); play(); }
    if (e.key === 'ArrowRight') seek(S.t + (e.shiftKey ? beat() : 1 / fps()));
    if (e.key === 'ArrowLeft') seek(S.t - (e.shiftKey ? beat() : 1 / fps()));
    if ((e.metaKey || e.ctrlKey) && e.key === 'z') { e.preventDefault(); const stack = e.shiftKey ? S.redo : S.undo, other = e.shiftKey ? S.undo : S.redo; if (!stack.length) return; other.push(JSON.stringify(S.doc)); S.doc = JSON.parse(stack.pop()); commit('undo', null, { history: false }); }
  });
  addEventListener('resize', () => { fit(); renderTimeline(); });

  $('#docTitle').textContent = doc.meta.title || '';
  await reload(); fit(); renderAll();
  // test / agent hook: the same operations the UI performs
  window.STUDIO = { S, seek, select, commit, reload, get issues() { return [...S.issues, ...S.renderIssues]; }, ready: true };
})();
