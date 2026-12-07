// <kiko-agent>: the film's one character, the carrier the camera follows. A solid, not a flat shape: a rounded black
// body (a superellipsoid) turned in 3D by yaw, pitch and roll and projected every frame, so a turn changes its outline,
// the eyes slide over the surface and foreshorten, and the antenna moves in depth.
// It is alive on its own (alive 0..1): it breathes, sways, glances and blinks on a seeded schedule, so two moments are
// never in step, and its antenna lags the body and settles like a spring. squash keeps its volume, anchored at its feet.
// Everything is drawn from t and the props, so any frame renders the same in any order.
const NS = 'http://www.w3.org/2000/svg';
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const smooth = (x) => {
  x = clamp(x);
  return x * x * (3 - 2 * x);
};
const DEG = Math.PI / 180;
function el(tag, attrs) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  return e;
}

// the body: |x/A|^E + |y/B|^E + |z/C|^E = 1, centre (0,0,0), feet at y = +B (screen y grows down)
// round 1 makes it a ball (a sphere, flat black, small eyes close together); 0 the rounded cube
const shapes = new Map();
function shape(round) {
  const k = Math.round(clamp(round) * 20) / 20;
  if (shapes.has(k)) return shapes.get(k);
  const S = { A: 36 - 2 * k, B: 34, C: 34, E: 2.2 - 0.2 * k };
  const sgn = (c, p) => Math.sign(c) * Math.pow(Math.abs(c), p);
  const surface = (u, v) => {
    const cu = Math.cos(u),
      su = Math.sin(u),
      cv = Math.cos(v),
      sv = Math.sin(v),
      p = 2 / S.E;
    return [S.A * sgn(cv, p) * sgn(su, p), S.B * sgn(sv, p), S.C * sgn(cv, p) * sgn(cu, p)];
  };
  S.samples = [];
  for (let i = 1; i < 18; i++) for (let j = 0; j < 40; j++) S.samples.push(surface((j / 40) * 2 * Math.PI, -Math.PI / 2 + (i / 18) * Math.PI));
  S.samples.push([0, -S.B, 0], [0, S.B, 0]);
  shapes.set(k, S);
  return S;
}
const sgnpow = (c, p) => Math.sign(c) * Math.pow(Math.abs(c), p);
// the point of the body along a direction from its centre (for the eyes and the antenna's foot)
function along(d, { A, B, C, E }) {
  const f = Math.pow(Math.pow(Math.abs(d[0] / A), E) + Math.pow(Math.abs(d[1] / B), E) + Math.pow(Math.abs(d[2] / C), E), -1 / E);
  const p = [d[0] * f, d[1] * f, d[2] * f];
  const n = [sgnpow(p[0] / A, E - 1) / A, sgnpow(p[1] / B, E - 1) / B, sgnpow(p[2] / C, E - 1) / C];
  const l = Math.hypot(...n);
  return { p, n: [n[0] / l, n[1] / l, n[2] / l] };
}
function rotation(yaw, pitch, roll) {
  // R = Rz(roll) · Rx(pitch) · Ry(yaw)
  const cy = Math.cos(yaw),
    sy = Math.sin(yaw),
    cp = Math.cos(pitch),
    sp = Math.sin(pitch),
    cr = Math.cos(roll),
    sr = Math.sin(roll);
  const ry = [
    [cy, 0, sy],
    [0, 1, 0],
    [-sy, 0, cy],
  ];
  const rx = [
    [1, 0, 0],
    [0, cp, -sp],
    [0, sp, cp],
  ];
  const rz = [
    [cr, -sr, 0],
    [sr, cr, 0],
    [0, 0, 1],
  ];
  const mul = (a, b) => a.map((r) => [0, 1, 2].map((j) => r[0] * b[0][j] + r[1] * b[1][j] + r[2] * b[2][j]));
  return mul(rz, mul(rx, ry));
}
const apply = (m, v) => [
  m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
  m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
  m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
];
function hull(pts) {
  // monotone chain, counter-clockwise
  pts = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [],
    hi = [];
  for (const p of pts) {
    while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop();
    lo.push(p);
  }
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop();
    hi.push(p);
  }
  return lo.slice(0, -1).concat(hi.slice(0, -1));
}
// a closed smooth path through points (Catmull-Rom as cubic Béziers)
function closedPath(q) {
  const n = q.length,
    f = (v) => v.toFixed(2);
  let d = `M${f(q[0][0])} ${f(q[0][1])}`;
  for (let i = 0; i < n; i++) {
    const p0 = q[(i - 1 + n) % n],
      p1 = q[i],
      p2 = q[(i + 1) % n],
      p3 = q[(i + 2) % n];
    d += `C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`;
  }
  return d + 'Z';
}

// the idle life: a seeded sum of slow waves, and glances that ease from one target to the next
function idle(t, rnd) {
  const wave = (k, f) => Math.sin(2 * Math.PI * (t * f + rnd(k)));
  const SLOT = 1.6;
  const i = Math.floor(t / SLOT),
    x = (t - i * SLOT) / SLOT;
  const target = (n) => (n % 3 === 2 ? 0 : (rnd(100 + n) - 0.5) * 2);
  const g = target(i - 1) + (target(i) - target(i - 1)) * smooth(x / 0.22); // a glance takes ~0.35 s, then holds
  const gy = (rnd(300 + i) - 0.5) * 0.5 * smooth(x / 0.22) + (rnd(299 + i) - 0.5) * 0.5 * (1 - smooth(x / 0.22));
  return {
    breathe: 0.5 + 0.5 * wave(1, 1 / 3.1),
    yaw: 9 * g + 3 * wave(2, 0.23),
    pitch: 4 * wave(3, 0.31) + 5 * gy,
    roll: 3.2 * wave(4, 0.19) + 1.4 * wave(5, 0.47),
    bob: 1.6 * wave(6, 0.37),
    look: 0.35 * g,
    lookY: 0.4 * gy,
  };
}
// blinks on a seeded schedule (every 2.2–4.4 s, now and then a double): the lids close in 0.07 s and reopen over
// 0.28 s, passing open by ~8 % before they settle
function lids(t, rnd) {
  let at = 0.9 + rnd(500) * 1.2,
    open = 1;
  for (let k = 0; at < t + 0.01 && k < 400; k++) {
    const s = t - at;
    if (s >= 0 && s < 0.07) open = Math.min(open, 1 - smooth(s / 0.07));
    else if (s >= 0.07 && s < 0.35) {
      const u = (s - 0.07) / 0.28;
      open = 1 - Math.pow(1 - u, 3) * Math.cos(u * Math.PI * 1.5);
    }
    at += rnd(600 + k) < 0.18 ? 0.32 : 2.2 + rnd(700 + k) * 2.2;
  }
  return clamp(open, 0, 1.1);
}

export default class KikoAgent extends HTMLElement {
  build() {
    const svg = el('svg', { viewBox: '0 0 100 100', width: '100%', height: '100%', overflow: 'visible' });
    svg.style.display = 'block';
    const defs = el('defs', {});
    this.gid = 'kiko-' + Math.random().toString(36).slice(2, 8);
    this.grad = el('radialGradient', { id: this.gid, cx: '0.38', cy: '0.3', r: '0.9' });
    this.grad.append(
      el('stop', { offset: '0', 'stop-color': '#2a2c30' }),
      el('stop', { offset: '0.55', 'stop-color': '#0c0d0f' }),
      el('stop', { offset: '1', 'stop-color': '#030304' }),
    );
    this.clip = el('clipPath', { id: this.gid + '-c' });
    this.clipBody = el('path', {});
    this.clip.append(this.clipBody);
    defs.append(this.grad, this.clip);
    this.disc = el('circle', { cx: 50, cy: 56, r: 50, fill: '#ffffff' });
    this.back = el('g', {});
    this.stalk = el('path', { fill: 'none', stroke: '#0f9d63', 'stroke-width': 4.6, 'stroke-linecap': 'round' });
    this.ball = el('circle', { r: 7, fill: '#0f9d63' });
    this.body = el('path', { fill: `url(#${this.gid})` });
    this.e1 = el('path', { fill: '#ffffff' });
    this.e2 = el('path', { fill: '#ffffff' });
    this.front = el('g', {});
    this.eyes = el('g', { 'clip-path': `url(#${this.gid}-c)` });
    this.eyes.append(this.e1, this.e2);
    // the glasses: two lenses (a frame and a tinted glass with a glint), a bridge, and two arms that run back to the
    // sides of the head; drawn in 3D like the rest, so a turn shows them in perspective and an arm goes behind
    this.gArmB = [el('path', {}), el('path', {})];
    this.gArmF = [el('path', {}), el('path', {})];
    this.gLens = [el('path', {}), el('path', {})];
    this.gGlint = [el('path', {}), el('path', {})];
    this.gBridge = el('path', { fill: 'none' });
    this.gBack = el('g', {});
    this.gBack.append(...this.gArmB);
    this.gFront = el('g', {});
    this.gFront.append(...this.gArmF, ...this.gLens, ...this.gGlint, this.gBridge);
    // what it wears besides glasses (wear): drawn in 3D like the glasses, some parts behind the head, some in front
    this.wBack = el('g', {});
    this.wFront = el('g', {});
    this.wParts = Array.from({ length: 6 }, () => el('path', {}));
    svg.append(defs, this.disc, this.wBack, this.gBack, this.back, this.body, this.eyes, this.front, this.gFront, this.wFront);
    this.append(svg);
  }
  renderAt(t, p, ctx) {
    if (!this.body) this.build();
    const rnd = (i) => (ctx && ctx.random ? ctx.random(i) : (((Math.sin(i * 12.9898) * 43758.5453) % 1) + 1) % 1);
    const life = clamp(num(p.alive, 1));
    const wake = clamp(num(p.wake, 1));
    const lf = idle(t, rnd);
    const look = num(p.look) + lf.look * life * wake,
      lookY = num(p.lookY) + lf.lookY * life * wake;
    // a glance is mostly the head turning (so what it wears turns with it), and only a little the eyes sliding
    const yaw = (num(p.yaw) + lf.yaw * life * wake + look * 28) * DEG;
    const pitch = (num(p.pitch) + lf.pitch * life * wake - lookY * 24) * DEG;
    const roll = (num(p.roll) + lf.roll * life) * DEG;
    const R = rotation(yaw, pitch, roll);
    const round = clamp(num(p.round)),
      S = shape(round),
      B = S.B;
    const tone = String(p.tone || '')
      .split(',')
      .map((c) => c.trim())
      .filter(Boolean);
    const stops = tone.length === 3 ? tone : round > 0.5 ? ['#000000', '#000000', '#000000'] : ['#2a2c30', '#0c0d0f', '#030304'];
    this.grad.querySelectorAll('stop').forEach((st, i) => st.setAttribute('stop-color', stops[i]));
    const accent = String(p.accent || '#0f9d63');
    this.stalk.setAttribute('stroke', accent);
    this.ball.setAttribute('fill', accent);
    // a rim of light round the body, so a dark Kiko reads on a dark ground
    this.body.style.filter = p.rim ? `drop-shadow(0 0 1.6px ${p.rim}) drop-shadow(0 0 5px ${p.rim})` : '';
    // squash keeps the volume: shorter is wider, anchored at the feet; breathing is a 1.5 % squash
    const s = num(p.squash) + 0.03 * (lf.breathe - 0.5) * life;
    const sy = clamp(1 - s * 0.3, 0.35, 1.8),
      sxz = 1 / Math.sqrt(sy);
    const cx = 50,
      feet = 90,
      bob = lf.bob * life * wake;
    const F = 420; // a long lens: a little perspective
    // stretch: a fast move draws it long along the way it travels (stretchAngle, degrees; 0 is to the right), thinner
    // across, keeping its area, about its centre
    const st = Math.max(0, num(p.stretch)),
      sa = num(p.stretchAngle) * DEG,
      ca = Math.cos(sa),
      sn = Math.sin(sa);
    const along2 = 1 + st,
      across2 = 1 / Math.sqrt(1 + st),
      mid = feet - B * sy;
    const proj = (v) => {
      const r = apply(R, v);
      const k = F / (F - r[2]);
      let x = r[0] * sxz * k,
        y = r[1] * sy * k;
      if (st > 0) {
        const u = x * ca + y * sn,
          w = -x * sn + y * ca;
        x = u * along2 * ca - w * across2 * sn;
        y = u * along2 * sn + w * across2 * ca;
      }
      return [cx + x, mid + y + Math.min(0, bob), r[2]]; // feet stay down; it only bobs up
    };
    const outline = hull(S.samples.map((v) => proj(v)));
    const bodyPath = closedPath(outline);
    this.body.setAttribute('d', bodyPath);
    this.clipBody.setAttribute('d', bodyPath); // an eye at the edge goes round the edge, never past it
    // the highlight sits where the body faces the light (up and left of the camera)
    const lightN = apply(R, [-0.35, -0.55, 0.75]);
    this.grad.setAttribute('cx', clamp(0.5 + lightN[0] * 0.25, 0.15, 0.85).toFixed(3));
    this.grad.setAttribute('cy', clamp(0.5 + lightN[1] * 0.3, 0.1, 0.8).toFixed(3));

    // eyes: two capsules on the surface, sliding with the gaze, foreshortened as the surface turns away
    const open = Math.max(0.1, wake * (p.blink !== false ? lids(t, rnd) : 1));
    for (const [eye, side] of [
      [this.e1, -1],
      [this.e2, 1],
    ]) {
      const gz = 1 - 0.6 * clamp(num(p.glasses)); // behind glasses the eyes stay inside the lenses
      const dir = [side * (0.42 - 0.17 * round) + look * 0.14 * gz, -0.2 + 0.34 * round + lookY * 0.1 * gz, 1];
      const { p: at, n } = along(dir, S);
      const c = proj(at);
      const nz = apply(R, n)[2];
      const vis = smooth((nz - 0.05) / 0.25);
      if (vis <= 0.001) {
        eye.setAttribute('d', '');
        continue;
      }
      // the eye's own axes on the surface, projected: across (tangent along x) and up (tangent along y)
      const ax = proj([at[0] + 1, at[1], at[2]]),
        ay = proj([at[0], at[1] - 1, at[2]]);
      const ux = [ax[0] - c[0], ax[1] - c[1]],
        uy = [ay[0] - c[0], ay[1] - c[1]];
      const w = 4.6 - 0.7 * round,
        h = (9.2 - 0.6 * round) * open;
      const pts = [];
      for (let i = 0; i < 24; i++) {
        // a capsule, as an ellipse with flattened sides
        const a = (i / 24) * 2 * Math.PI,
          ex = Math.cos(a) * w,
          ey = Math.sign(Math.sin(a)) * Math.pow(Math.abs(Math.sin(a)), 0.7) * h;
        pts.push([c[0] + ux[0] * ex + uy[0] * -ey, c[1] + ux[1] * ex + uy[1] * -ey]);
      }
      eye.setAttribute('d', closedPath(pts));
      eye.setAttribute('opacity', vis.toFixed(3));
    }

    // the antenna: a stalk from the top of the head; its tip lags the body's sway and springs back
    const a = clamp(num(p.antenna, 1), 0, 1.3);
    if (a < 0.01) {
      this.stalk.setAttribute('d', '');
      this.ball.setAttribute('r', 0);
    } else {
      const top = along([0.05, -1, 0.1], S).p;
      const base = proj(top);
      const lag = idle(t - 0.12, rnd),
        v = (lf.roll - lag.roll) * life; // sway velocity, delayed
      const settle = Math.sin(2 * Math.PI * t * 1.7 + rnd(9)) * 0.6 * life;
      const len = 13 * a;
      const tipLocal = [top[0] - (v * 1.6 + settle), top[1] - len * (1 + s * 0.2), top[2] + (lf.pitch - lag.pitch) * 0.8 * life];
      const tip = proj(tipLocal);
      const mid = proj([top[0] - (v * 0.6 + settle * 0.3), top[1] - len * 0.55, top[2]]);
      this.stalk.setAttribute(
        'd',
        `M${base[0].toFixed(2)} ${base[1].toFixed(2)} Q${(2 * mid[0] - (base[0] + tip[0]) / 2).toFixed(2)} ${(2 * mid[1] - (base[1] + tip[1]) / 2).toFixed(2)} ${tip[0].toFixed(2)} ${tip[1].toFixed(2)}`,
      );
      this.ball.setAttribute('cx', tip[0].toFixed(2));
      this.ball.setAttribute('cy', tip[1].toFixed(2));
      this.ball.setAttribute('r', (7 * Math.min(1, a) * (F / (F - tip[2]))).toFixed(2));
      // behind the head when the tip leans away from the camera, in front when it leans in
      const host = tip[2] < -2 ? this.back : this.front;
      if (this.stalk.parentNode !== host) host.append(this.stalk, this.ball);
    }
    // body 0 leaves only what it wears (the glasses flying in on their own)
    const bodyOn = num(p.body, 1) > 0.5;
    for (const n of [this.body, this.eyes, this.back, this.front]) n.style.display = bodyOn ? '' : 'none';
    this.glasses(clamp(num(p.glasses), 0, 1.3), proj, R, String(p.glassesColor || '#3ddc84'), bodyOn);
    this.wear(String(p.wear || 'none'), clamp(num(p.wearOn, 1), 0, 1.2), String(p.wearColor || accent), proj, R, S, bodyOn);
    // slotOf: stand in a line's slot (pill-headline slotId), shifted sideways by where the line puts it; slotMix 0..1
    // eases in and out of it
    const slot = p.slotOf ? (num(globalThis.__mogaSlots?.[p.slotOf]) + num(p.slotBase)) * clamp(num(p.slotMix, 1)) : 0;
    this.firstElementChild.style.transform = slot ? `translateX(${slot.toFixed(1)}px)` : '';
    const d = clamp(num(p.disc));
    this.disc.setAttribute('r', (62 * d).toFixed(2));
    if (!bodyOn) this.disc.setAttribute('opacity', '0');
    this.disc.setAttribute('opacity', d > 0.01 ? '1' : '0');
  }

  wear(kind, k, color, proj, R, S, bodyOn) {
    const P = this.wParts;
    P.forEach((n) => {
      n.setAttribute('d', '');
      n.removeAttribute('fill');
      n.removeAttribute('stroke');
      n.setAttribute('opacity', '1');
    });
    if (kind === 'none' || k < 0.01 || !bodyOn) return;
    const { A, B, C } = S;
    const fmt = (q) => `${q[0].toFixed(2)} ${q[1].toFixed(2)}`;
    const poly = (pts) => closedPath(pts.map((v) => proj(v)));
    const line = (pts) => pts.map((v, i) => (i ? 'L' : 'M') + fmt(proj(v))).join('');
    const put = (n, front) => {
      const g = front ? this.wFront : this.wBack;
      if (n.parentNode !== g) g.append(n);
    };
    const facing = (v) => apply(R, v)[2]; // > 0: that side turns towards the camera
    const lift = (1 - k) * 18; // it drops onto the head as it comes on (wearOn 0 → 1)
    const ring = (cy, rx, rz, cz = 0, n = 32) =>
      Array.from({ length: n }, (_, i) => {
        const a = (i / n) * 2 * Math.PI;
        return [Math.cos(a) * rx, cy, cz + Math.sin(a) * rz];
      });
    if (kind === 'headphones') {
      // a band over the top from ear to ear, and a cup on each side
      const band = [];
      for (let i = 0; i <= 24; i++) {
        const a = -Math.PI / 2 + (i / 24) * Math.PI;
        band.push([Math.sin(a) * (A + 4), -Math.cos(a) * (B + 10) + 4 - lift, -2]);
      }
      // the half of the band on the camera's side of the head is drawn over it, the far half behind it, so a turned
      // head shows the band going over its top and never through its face
      const near = [],
        far = [];
      let prevNear = null;
      for (const v of band) {
        const isNear = apply(R, v)[2] >= -2.5;
        if (prevNear !== null && isNear !== prevNear) (isNear ? near : far).push(null);
        (isNear ? near : far).push(v);
        prevNear = isNear;
      }
      const seg = (pts) => pts.map((v, i) => (v ? (i && pts[i - 1] ? 'L' : 'M') + fmt(proj(v)) : '')).join('');
      for (const [n, pts, front] of [
        [P[0], near, true],
        [P[3], far, false],
      ]) {
        n.setAttribute('d', pts.filter(Boolean).length > 1 ? seg(pts) : '');
        n.setAttribute('fill', 'none');
        n.setAttribute('stroke', color);
        n.setAttribute('stroke-width', '5');
        n.setAttribute('stroke-linecap', 'round');
        put(n, front);
      }
      [-1, 1].forEach((side, i) => {
        const cup = [];
        for (const off of [A - 2, A + 7])
          for (let j = 0; j < 24; j++) {
            const a = (j / 24) * 2 * Math.PI;
            cup.push([side * off, 2 + Math.cos(a) * 12 - lift, -2 + Math.sin(a) * 10.5]);
          }
        const n = P[1 + i];
        n.setAttribute('d', closedPath(hull(cup.map((v) => proj(v)))));
        n.setAttribute('fill', color);
        put(n, facing([side, 0, 0]) > -0.25);
      });
    } else if (kind === 'cap' || kind === 'beanie') {
      // a dome: the hull of the top of the head, a little bigger; a cap adds a brim pointing forward
      const top = S.samples.filter((v) => v[1] < -B * (kind === 'beanie' ? 0.2 : 0.3)).map((v) => [v[0] * 1.07, v[1] * 1.07 - lift, v[2] * 1.07]);
      P[0].setAttribute('d', closedPath(hull(top.map((v) => proj(v)))));
      P[0].setAttribute('fill', color);
      put(P[0], true);
      if (kind === 'cap') {
        const brim = ring(-B * 0.4 - lift, A * 0.8, C * 0.66, C * 0.6, 28).map((v) => [v[0], v[1] + (v[2] - C * 0.6) * 0.32, v[2]]);
        P[1].setAttribute('d', poly(brim));
        P[1].setAttribute('fill', color);
        P[1].setAttribute('opacity', '0.92');
        put(P[1], facing([0, 0, 1]) > -0.2);
      } else {
        const pom = ring(-B * 1.18 - lift, 6, 6, 0, 20);
        const c = proj([0, -B * 1.2 - lift, 0]);
        P[1].setAttribute('d', `M${(c[0] - 6).toFixed(2)} ${c[1].toFixed(2)}a6 6 0 1 0 12 0a6 6 0 1 0 -12 0Z`);
        P[1].setAttribute('fill', '#ffffff');
        put(P[1], true);
        const cuff = ring(-B * 0.3 - lift, A * 1.04, C * 1.04, 0, 32).filter((v) => v[2] > -4);
        P[2].setAttribute('d', line(cuff));
        P[2].setAttribute('fill', 'none');
        P[2].setAttribute('stroke', 'rgba(255,255,255,0.35)');
        P[2].setAttribute('stroke-width', '2.4');
        put(P[2], true);
        void pom;
      }
    } else if (kind === 'crown') {
      const n = 10,
        pts = [];
      for (let i = 0; i <= n; i++) {
        const a = Math.PI + (i / n) * Math.PI;
        const r = 0.62;
        pts.push([Math.cos(a) * A * r, -B * 0.98 - lift - (i % 2 ? 12 : 0), Math.sin(-a) * C * r * 0.2 + 6]);
      }
      const base = [
        [A * 0.62, -B * 0.92 - lift, 6],
        [-A * 0.62, -B * 0.92 - lift, 6],
      ];
      P[0].setAttribute('d', line([...pts, ...base]) + 'Z');
      P[0].setAttribute('fill', color);
      put(P[0], true);
    } else if (kind === 'bow') {
      // a bow tie under the chin, in front
      const y = B * 0.62,
        z = C * 0.86,
        w = 13,
        h = 7.5;
      const L = [
          [0, y, z + 2],
          [-w, y - h, z - 3],
          [-w, y + h, z - 3],
        ],
        Rr = [
          [0, y, z + 2],
          [w, y - h, z - 3],
          [w, y + h, z - 3],
        ];
      P[0].setAttribute('d', line(L) + 'Z');
      P[0].setAttribute('fill', color);
      P[1].setAttribute('d', line(Rr) + 'Z');
      P[1].setAttribute('fill', color);
      const c = proj([0, y, z + 3]);
      P[2].setAttribute('d', `M${(c[0] - 3.4).toFixed(2)} ${c[1].toFixed(2)}a3.4 3.4 0 1 0 6.8 0a3.4 3.4 0 1 0 -6.8 0Z`);
      P[2].setAttribute('fill', color);
      const vis = clamp((facing([0, 0, 1]) + 0.1) / 0.3) * Math.min(1, k);
      [P[0], P[1], P[2]].forEach((q) => {
        q.setAttribute('opacity', vis.toFixed(3));
        put(q, true);
      });
    } else if (kind === 'halo') {
      const r = ring(-B * 1.32 - lift, A * 0.62, C * 0.28, 0, 40);
      P[0].setAttribute('d', poly(r));
      P[0].setAttribute('fill', 'none');
      P[0].setAttribute('stroke', color);
      P[0].setAttribute('stroke-width', '3.2');
      put(P[0], true);
    }
    if (kind !== 'bow') P.forEach((q) => q.getAttribute('d') && q.setAttribute('opacity', String(Math.min(1, k * 1.4).toFixed(3))));
  }

  glasses(g, proj, R, color, bodyOn = true) {
    const parts = [...this.gArmB, ...this.gArmF, ...this.gLens, ...this.gGlint, this.gBridge];
    if (g < 0.01) {
      parts.forEach((n) => n.setAttribute('d', ''));
      return;
    }
    const Y = 4.6,
      Z = 35.8,
      RX = 12.4 * g,
      RY = 12.2 * g,
      CX = 13.4,
      WRAP = 0.22;
    const sw = 2.8 * g;
    const face = apply(R, [0, 0, 1])[2]; // the lenses face the camera this much
    const vis = bodyOn ? clamp((face + 0.15) / 0.35) : 1; // on their own, nothing hides them
    const fmt = (q) => `${q[0].toFixed(2)} ${q[1].toFixed(2)}`;
    [-1, 1].forEach((side, i) => {
      // a lens: a rounded square in a plane turned a little round the head (WRAP), its centre in front of the eye
      const c = [side * CX, Y, Z - 1.2],
        ca = Math.cos(side * WRAP),
        sa = Math.sin(side * WRAP);
      const at = (x, y) => proj([c[0] + x * ca, c[1] + y, c[2] - x * sa]);
      const pts = [];
      for (let j = 0; j < 36; j++) {
        const a = (j / 36) * 2 * Math.PI,
          cs = Math.cos(a),
          sn = Math.sin(a);
        pts.push(at(Math.sign(cs) * Math.pow(Math.abs(cs), 0.6) * RX, Math.sign(sn) * Math.pow(Math.abs(sn), 0.6) * RY));
      }
      const lens = this.gLens[i];
      lens.setAttribute('d', closedPath(pts));
      Object.assign(lens.style, {});
      lens.setAttribute('fill', 'none'); // a plain wire frame: the eyes show through
      lens.setAttribute('stroke', color);
      lens.setAttribute('stroke-width', sw.toFixed(2));
      lens.setAttribute('stroke-linejoin', 'round');
      lens.setAttribute('opacity', vis.toFixed(3));
      const gl = this.gGlint[i];
      const g1 = at(-RX * 0.55, -RY * 0.1),
        g2 = at(-RX * 0.1, -RY * 0.55);
      gl.setAttribute('d', `M${fmt(g1)} L${fmt(g2)}`);
      gl.setAttribute('stroke', 'rgba(255,255,255,0.85)');
      gl.setAttribute('stroke-width', (sw * 0.55).toFixed(2));
      gl.setAttribute('stroke-linecap', 'round');
      gl.setAttribute('opacity', '0'); // no glint: a plain frame
      // an arm: from the lens's outer edge back along the side of the head to just behind the ear
      const e0 = [c[0] + side * RX * ca, Y - RY * 0.45, c[2] - side * RX * sa];
      const e1 = [side * 33.6, Y - RY * 0.55, 10],
        e2 = [side * 34.6, Y - RY * 0.6, -14];
      const p0 = proj(e0),
        p1 = proj(e1),
        p2 = proj(e2);
      const front = `M${fmt(p0)} L${fmt(p1)}`,
        back = `M${fmt(p1)} L${fmt(p2)}`;
      for (const [n, d] of [
        [this.gArmF[i], front],
        [this.gArmB[i], back],
      ]) {
        n.setAttribute('d', d);
        n.setAttribute('fill', 'none');
        n.setAttribute('stroke', color);
        n.setAttribute('stroke-width', (sw * 0.8).toFixed(2));
        n.setAttribute('stroke-linecap', 'round');
      }
      // the far arm hides behind the head once the head turns away from it
      const armIn = apply(R, [side, 0, 0])[2]; // > 0: this side turns towards the camera
      this.gArmF[i].setAttribute('opacity', clamp(0.35 + armIn * 2).toFixed(3));
      this.gArmB[i].setAttribute('opacity', clamp(armIn * 3).toFixed(3));
      if (!bodyOn) {
        this.gArmF[i].setAttribute('opacity', 1);
        this.gArmB[i].setAttribute('opacity', 1);
      }
      if (armIn > 0.05) {
        if (this.gArmB[i].parentNode !== this.gFront) this.gFront.prepend(this.gArmB[i]);
      } else if (this.gArmB[i].parentNode !== this.gBack) this.gBack.append(this.gArmB[i]);
    });
    // the bridge, a little arch between the lenses
    const b0 = proj([-CX + RX * 0.98, Y - RY * 0.35, Z - 0.6]),
      b1 = proj([0, Y - RY * 0.62, Z + 0.4]),
      b2 = proj([CX - RX * 0.98, Y - RY * 0.35, Z - 0.6]);
    this.gBridge.setAttribute('d', `M${fmt(b0)} Q${(2 * b1[0] - (b0[0] + b2[0]) / 2).toFixed(2)} ${(2 * b1[1] - (b0[1] + b2[1]) / 2).toFixed(2)} ${fmt(b2)}`);
    this.gBridge.setAttribute('stroke', color);
    this.gBridge.setAttribute('stroke-width', (sw * 0.85).toFixed(2));
    this.gBridge.setAttribute('stroke-linecap', 'round');
    this.gBridge.setAttribute('opacity', vis.toFixed(3));
  }
}
