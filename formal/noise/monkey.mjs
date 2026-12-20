import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const sources = ['film-grain', 'glitch', 'dissolve'].map(
  (name) =>
    readFileSync(new URL(`../../engine/library/shaders/${name}.tsx`, import.meta.url), 'utf8')
      .split('frag={`')[1]
      .split('`}')[0],
);
const dir = mkdtempSync(join(tmpdir(), 'noise-'));
try {
  const file = join(dir, 'test.html');
  writeFileSync(
    file,
    `<body><script>try{document.body.textContent='PASS '+JSON.stringify((${run})(${JSON.stringify(sources)}))}catch(e){document.body.textContent=e.stack}</script>`,
  );
  const output = execFileSync(
    process.argv[2],
    [
      '--no-first-run',
      '--disable-background-networking',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--dump-dom',
      pathToFileURL(file).href,
    ],
    { encoding: 'utf8', timeout: 120000, windowsHide: true },
  );
  if (!output.includes('<body>PASS ')) throw Error(output);
  console.log(output);
} finally {
  rmSync(dir, { recursive: true, force: true });
}

function run(src) {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 32;
  const g = c.getContext('webgl', { antialias: false });
  if (!g) throw Error('no GL');
  const data = new Uint8Array(8192),
    out = new Uint8Array(8192);
  for (let i = 0; i < 2048; i++) data.set([64 + (i % 64) * 2, 120, 128, 255], 4 * i);
  let live = 0,
    created = 0,
    draws = 0;
  function create() {
    const t = g.createTexture();
    g.bindTexture(g.TEXTURE_2D, t);
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, 64, 32, 0, g.RGBA, g.UNSIGNED_BYTE, data);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR);
    const b = g.createBuffer();
    g.bindBuffer(g.ARRAY_BUFFER, b);
    g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW);
    const ps = src.map((f) => {
      const p = g.createProgram();
      const ss = [
        ['VERTEX', 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}'],
        ['FRAGMENT', 'precision highp float;uniform vec2 uRes;uniform float uT;\n' + f],
      ].map(([k, s]) => {
        let h = g.createShader(g[k + '_SHADER']);
        g.shaderSource(h, s);
        g.compileShader(h);
        if (!g.getShaderParameter(h, g.COMPILE_STATUS)) throw Error(g.getShaderInfoLog(h));
        g.attachShader(p, h);
        return h;
      });
      g.bindAttribLocation(p, 0, 'a');
      g.linkProgram(p);
      if (!g.getProgramParameter(p, g.LINK_STATUS)) throw Error(g.getProgramInfoLog(p));
      for (let h of ss) {
        g.detachShader(p, h);
        g.deleteShader(h);
        if (g.isShader(h)) throw Error('shader');
      }
      return p;
    });
    live += ps.length + 2;
    created++;
    return {
      draw(s) {
        const p = ps[s.p];
        g.useProgram(p);
        g.enableVertexAttribArray(0);
        g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0);
        g.uniform2f(g.getUniformLocation(p, 'uRes'), 64, 32);
        for (let [k, v] of Object.entries({ ...s, T: s.frame / 30 })) g.uniform1f(g.getUniformLocation(p, 'u' + k), v);
        g.drawArrays(g.TRIANGLES, 0, 3);
        g.readPixels(0, 0, 64, 32, g.RGBA, g.UNSIGNED_BYTE, out);
        if (g.getError() || g.isContextLost()) throw Error('GL');
        draws++;
        return out.slice();
      },
      close() {
        g.useProgram(null);
        g.disableVertexAttribArray(0);
        g.bindBuffer(g.ARRAY_BUFFER, null);
        g.bindTexture(g.TEXTURE_2D, null);
        for (let p of ps) g.deleteProgram(p);
        g.deleteBuffer(b);
        g.deleteTexture(t);
        g.finish();
        if (ps.some((p) => g.isProgram(p)) || g.isBuffer(b) || g.isTexture(t) || g.getError()) throw Error('release');
        live -= ps.length + 2;
      },
    };
  }
  let r = create(),
    s = { p: 0, frame: 0, Seed: 0, Size: 1, Rate: 24, Amount: 1, Progress: 0.5, Softness: 0.1 };
  function eq(a, b) {
    return a.every((v, i) => v === b[i]);
  }
  const seeds = [
    0,
    2 ** -54,
    1 - 2 ** -24,
    1 + 2 ** -23,
    -0.75,
    0.25,
    0.5,
    0.75,
    1,
    -1,
    4091,
    -65535,
    65535,
    65536,
    128070,
    128071,
    1000000,
    2147483647,
    3.4028234663852886e38,
    Number.MAX_VALUE,
    2 ** -126,
  ];
  const boundaries = [...seeds, ...seeds.map((x) => -x)];
  for (const Seed of boundaries) {
    const pixels = r.draw({ ...s, Seed });
    // Green is constant on input. Quantisation allows occasional ties between neighbours.
    const green = pixels.filter((_, i) => i % 4 === 1);
    const pairs = green.filter((v, i) => i % 64 !== 0 && v === green[i - 1]).length;
    if (new Set(green).size < 200 || pairs > 100) throw Error('collapsed grain ' + Seed);
  }
  for (const p of [0, 1]) {
    const zero = r.draw({ ...s, p });
    for (const sign of [-1, 1]) {
      const integer = r.draw({ ...s, p, Seed: sign });
      for (const Seed of [sign * (1 - 2 ** -24), sign * (1 + 2 ** -23)])
        if (eq(integer, r.draw({ ...s, p, Seed }))) throw Error('rounded seed ' + p + ' ' + Seed);
    }
    for (const Seed of boundaries) if (Seed !== 0 && eq(zero, r.draw({ ...s, p, Seed }))) throw Error('seed ignored ' + p + ' ' + Seed);
    const ramp = [-0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75].map((Seed) => r.draw({ ...s, p, Seed }));
    if (ramp.some((a, i) => ramp.slice(0, i).some((b) => eq(a, b)))) throw Error('fractional keyframes collapsed ' + p);
    if (!eq(data, r.draw({ ...s, p, Amount: 0 }))) throw Error('zero amount');
  }
  for (const Progress of [0, 1])
    for (const Softness of [0, 1]) if (!eq(Progress ? data : new Uint8Array(8192), r.draw({ ...s, p: 2, Progress, Softness }))) throw Error('dissolve edge');
  const integers = [-65535, -4091, -1, 0, 1, 42, 65535];
  const original = src;
  const reference = original.slice(0, 2).map((f) => f.replace('patternSeed(uSeed)', 'floor(uSeed)'));
  const samples = integers.map((Seed) => [0, 1].map((p) => r.draw({ ...s, p, Seed })));
  r.close();
  src = reference;
  r = create();
  integers.forEach((Seed, i) =>
    samples[i].forEach((pixels, p) => {
      if (!eq(pixels, r.draw({ ...s, p, Seed }))) throw Error('changed integer ' + Seed);
    }),
  );
  r.close();
  src = original;
  r = create();
  const ops = ['preset', 'seed', 'edges', 'sizeRate', 'seek', 'redraw', 'recreate', 'keyframe'];
  const counts = Object.fromEntries(ops.map((op) => [op, 0]));
  for (let z of [2295, 4091, 0x354a71e7]) {
    const pick = (a) => a[((z = (Math.imul(1664525, z) + 1013904223) >>> 0) >>> 8) % a.length];
    for (let i = 0; i < 64; i++) {
      const op = pick(ops);
      counts[op]++;
      const before = r.draw(s);
      switch (op) {
        case 'preset':
          s.p = pick([0, 1, 2]);
          break;
        case 'seed':
          s.Seed = pick(boundaries);
          break;
        case 'edges':
          s.Amount = s.Progress = pick([0, 0.5, 1]);
          s.Softness = pick([0, 0.1, 1]);
          break;
        case 'sizeRate':
          s.Size = pick([0.5, 1, 1.5, 8]);
          s.Rate = pick([1, 12, 24, 60]);
          break;
        case 'seek':
          r.draw({ ...s, frame: s.frame + 33 });
          if (!eq(before, r.draw(s))) throw Error('seek');
          s.frame = pick([0, 1, 10, 20, 30, 2999]);
          break;
        case 'redraw':
          if (!eq(before, r.draw(s))) throw Error('redraw');
          break;
        case 'recreate':
          r.close();
          r = create();
          if (!eq(before, r.draw(s))) throw Error('recreate');
          break;
        case 'keyframe':
          s.frame = pick([0, 1, 2, 3, 4]);
          s.Seed = -0.75 + (1.5 * s.frame) / 4;
          break;
      }
      const a = r.draw(s);
      if (!eq(a, r.draw(s))) throw Error('repeat ' + op + ' ' + z);
    }
  }
  r.close();
  if (live || Object.values(counts).includes(0)) throw Error(JSON.stringify({ counts, live }));
  return { counts, created, draws, live };
}
