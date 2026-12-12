// <footage-shot> (examples/footage/components/footage-shot): the source of @moga/footage's clips. Each shot is one
// fragment shader that loops seamlessly: every motion in it runs on whole turns of one phase (`uA`, 2π·t/loop), so the
// last frame leads into the first. It fills the `width` × `height` box centred where it is placed.
//
// Each shot is the stage's GLSL as it is (the shared noise and lighting helpers, then the shot), drawn by a `<Shader>`
// shown while `shot` names it; a name it does not know draws glass-blobs, as the stage does.
export const params = {
  shot: { type: 'string', default: 'glass-blobs', group: 'Look' },
  loop: { type: 'number', default: 10, min: 1, group: 'Timing' },
  width: { type: 'number', default: 1920, min: 1, group: 'Box' },
  height: { type: 'number', default: 1080, min: 1, group: 'Box' },
};

export default () => (
  <Group id="shots">
    <Shader
      id="glass-blobs"
      when={
        shot === 'glass-blobs' ||
        (shot !== 'chrome-rings' && shot !== 'leaf-shadows' && shot !== 'water-caustics' && shot !== 'paper-light' && shot !== 'bokeh-night')
      }
      w={width}
      h={height}
      resolution={1}
      uA={(t) => ((((t % max(1, loop)) + max(1, loop)) % max(1, loop)) / max(1, loop)) * PI * 2}
      frag={`
precision highp float;
uniform vec2 uRes;
uniform float uT;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return v;
}

uniform float uA;
const float TAU = 6.28318530718;
// value noise sampled on a circle through a third axis: periodic in the loop, smooth in space
float noise3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  float n = i.x + i.y * 57.0 + i.z * 113.0;
  #define H(o) fract(sin(n + o) * 43758.5453)
  return mix(mix(mix(H(0.0), H(1.0), u.x), mix(H(57.0), H(58.0), u.x), u.y),
             mix(mix(H(113.0), H(114.0), u.x), mix(H(170.0), H(171.0), u.x), u.y), u.z);
}
float loopNoise(vec2 p, float r) {
  // two samples whose time axes are a turn apart, blended so the field returns to where it started
  float k = uA / TAU;
  float a = noise3(vec3(p, k * r));
  float b = noise3(vec3(p, (k - 1.0) * r));
  return mix(a, b, smoothstep(0.0, 1.0, k));
}
float loopFbm(vec2 p, float r) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * loopNoise(p, r); p = p * 2.02 + 7.3; a *= 0.5; }
  return v;
}
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + uA * 0.0) * 43758.5453) - 0.5; }

float smin(float a, float b, float k) { float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }
vec3 orbit(float i) {
  float a = uA + i * 1.2566;
  return vec3(cos(a + i) * (0.55 + 0.15 * sin(2.0 * a)), sin(2.0 * a + i * 0.7) * 0.35, sin(a + i * 2.1) * 0.45);
}
float map(vec3 p) {
  float d = 1e3;
  for (int i = 0; i < 5; i++) {
    float fi = float(i);
    d = smin(d, length(p - orbit(fi)) - (0.36 + 0.06 * sin(uA * 2.0 + fi * 1.7)), 0.42);
  }
  return d;
}
vec3 nrm(vec3 p) {
  vec2 e = vec2(0.002, 0.0);
  return normalize(vec3(map(p + e.xyy) - map(p - e.xyy), map(p + e.yxy) - map(p - e.yxy), map(p + e.yyx) - map(p - e.yyx)));
}
vec3 env(vec3 d) {
  // a studio: warm and cool softboxes over a soft grey sweep
  vec3 c = mix(vec3(0.82, 0.80, 0.84), vec3(0.95, 0.94, 0.96), d.y * 0.5 + 0.5);
  c += vec3(1.4, 1.1, 0.9) * smoothstep(0.85, 0.98, dot(d, normalize(vec3(-0.7, 0.6, 0.4))));
  c += vec3(0.7, 0.9, 1.5) * smoothstep(0.9, 0.99, dot(d, normalize(vec3(0.8, 0.3, 0.5))));
  return c;
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  vec3 ro = vec3(0.0, 0.0, 3.2), rd = normalize(vec3(uv, -1.6));
  vec3 bg = mix(vec3(0.86, 0.85, 0.88), vec3(0.97, 0.96, 0.98), uv.y + 0.5) - 0.08 * length(uv);
  float t = 0.0, hit = 0.0;
  for (int i = 0; i < 72; i++) {
    float d = map(ro + rd * t);
    if (d < 0.001) { hit = 1.0; break; }
    t += d;
    if (t > 6.0) break;
  }
  vec3 col = bg;
  if (hit > 0.5) {
    vec3 p = ro + rd * t, n = nrm(p);
    float fr = pow(1.0 - max(dot(n, -rd), 0.0), 3.0);
    // thin-film tint that slides with the surface's angle
    vec3 film = 0.5 + 0.5 * cos(TAU * (vec3(0.0, 0.33, 0.67) + dot(n, vec3(0.3, 0.5, 0.2)) * 1.4 + uA / TAU));
    vec3 refl = env(reflect(rd, n));
    vec3 body = mix(vec3(0.62, 0.66, 0.78), film, 0.45) * (0.35 + 0.65 * max(dot(n, normalize(vec3(-0.5, 0.8, 0.6))), 0.0));
    col = mix(body, refl, 0.25 + 0.65 * fr);
  }
  col = aces(col * 1.05);
  gl_FragColor = vec4(pow(col, vec3(0.95)) + grain(gl_FragCoord.xy) * 0.012, 1.0);
}
`}
    />
    <Shader
      id="chrome-rings"
      when={shot === 'chrome-rings'}
      w={width}
      h={height}
      resolution={1}
      uA={(t) => ((((t % max(1, loop)) + max(1, loop)) % max(1, loop)) / max(1, loop)) * PI * 2}
      frag={`
precision highp float;
uniform vec2 uRes;
uniform float uT;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return v;
}

uniform float uA;
const float TAU = 6.28318530718;
// value noise sampled on a circle through a third axis: periodic in the loop, smooth in space
float noise3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  float n = i.x + i.y * 57.0 + i.z * 113.0;
  #define H(o) fract(sin(n + o) * 43758.5453)
  return mix(mix(mix(H(0.0), H(1.0), u.x), mix(H(57.0), H(58.0), u.x), u.y),
             mix(mix(H(113.0), H(114.0), u.x), mix(H(170.0), H(171.0), u.x), u.y), u.z);
}
float loopNoise(vec2 p, float r) {
  // two samples whose time axes are a turn apart, blended so the field returns to where it started
  float k = uA / TAU;
  float a = noise3(vec3(p, k * r));
  float b = noise3(vec3(p, (k - 1.0) * r));
  return mix(a, b, smoothstep(0.0, 1.0, k));
}
float loopFbm(vec2 p, float r) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * loopNoise(p, r); p = p * 2.02 + 7.3; a *= 0.5; }
  return v;
}
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + uA * 0.0) * 43758.5453) - 0.5; }

mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
float torus(vec3 p, vec2 t) { vec2 q = vec2(length(p.xz) - t.x, p.y); return length(q) - t.y; }
float map(vec3 p) {
  vec3 a = p; a.yz *= rot(uA); a.xy *= rot(0.5);
  vec3 b = p; b.xz *= rot(-uA); b.xy *= rot(1.57 + 0.3 * sin(uA));
  vec3 c = p; c.xy *= rot(2.0 * uA); c.yz *= rot(1.1);
  return min(torus(a, vec2(0.95, 0.16)), min(torus(b, vec2(0.66, 0.14)), torus(c, vec2(0.4, 0.12))));
}
vec3 nrm(vec3 p) {
  vec2 e = vec2(0.0015, 0.0);
  return normalize(vec3(map(p + e.xyy) - map(p - e.xyy), map(p + e.yxy) - map(p - e.yxy), map(p + e.yyx) - map(p - e.yyx)));
}
vec3 env(vec3 d) {
  vec3 c = vec3(0.03, 0.032, 0.045) + vec3(0.14, 0.14, 0.18) * smoothstep(-0.4, 1.0, d.y);
  c += vec3(2.2, 2.0, 1.8) * smoothstep(0.12, 0.0, abs(d.y - 0.55)) * smoothstep(0.9, 0.2, abs(d.x));
  c += vec3(0.9, 1.3, 2.4) * smoothstep(0.14, 0.0, abs(d.x + 0.7)) * smoothstep(0.8, 0.0, abs(d.y));
  c += vec3(2.0, 1.2, 0.7) * smoothstep(0.12, 0.0, abs(d.x - 0.75)) * smoothstep(0.7, 0.0, abs(d.y + 0.1));
  return c;
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  vec3 ro = vec3(0.0, 0.0, 3.4), rd = normalize(vec3(uv, -1.7));
  float t = 0.0, hit = 0.0;
  for (int i = 0; i < 80; i++) {
    float d = map(ro + rd * t);
    if (d < 0.0008) { hit = 1.0; break; }
    t += d * 0.9;
    if (t > 6.0) break;
  }
  vec3 col = vec3(0.03, 0.032, 0.045) * (1.2 - length(uv));
  if (hit > 0.5) {
    vec3 p = ro + rd * t, n = nrm(p);
    vec3 r = reflect(rd, n);
    float fr = 0.6 + 0.4 * pow(1.0 - max(dot(n, -rd), 0.0), 2.0);
    col = env(r) * fr * vec3(0.95, 0.93, 0.9);
  }
  col = aces(col);
  gl_FragColor = vec4(pow(col, vec3(0.92)) + grain(gl_FragCoord.xy) * 0.01, 1.0);
}
`}
    />
    <Shader
      id="leaf-shadows"
      when={shot === 'leaf-shadows'}
      w={width}
      h={height}
      resolution={1}
      uA={(t) => ((((t % max(1, loop)) + max(1, loop)) % max(1, loop)) / max(1, loop)) * PI * 2}
      frag={`
precision highp float;
uniform vec2 uRes;
uniform float uT;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return v;
}

uniform float uA;
const float TAU = 6.28318530718;
// value noise sampled on a circle through a third axis: periodic in the loop, smooth in space
float noise3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  float n = i.x + i.y * 57.0 + i.z * 113.0;
  #define H(o) fract(sin(n + o) * 43758.5453)
  return mix(mix(mix(H(0.0), H(1.0), u.x), mix(H(57.0), H(58.0), u.x), u.y),
             mix(mix(H(113.0), H(114.0), u.x), mix(H(170.0), H(171.0), u.x), u.y), u.z);
}
float loopNoise(vec2 p, float r) {
  // two samples whose time axes are a turn apart, blended so the field returns to where it started
  float k = uA / TAU;
  float a = noise3(vec3(p, k * r));
  float b = noise3(vec3(p, (k - 1.0) * r));
  return mix(a, b, smoothstep(0.0, 1.0, k));
}
float loopFbm(vec2 p, float r) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * loopNoise(p, r); p = p * 2.02 + 7.3; a *= 0.5; }
  return v;
}
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + uA * 0.0) * 43758.5453) - 0.5; }

float canopy(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise3(vec3(p, 3.7)); p = p * 2.07 + 5.1; a *= 0.5; }
  return v;
}
// a pointed leaf: the overlap of two discs (a vesica), d < 0 inside
float leaf(vec2 q) {
  float r = 0.5;
  return max(length(q - vec2(0.0, 0.32)), length(q + vec2(0.0, 0.32))) - r;
}
float leaves(vec2 p, vec2 sway, float blur, float dens) {
  float sh = 0.0;
  for (int j = -1; j <= 1; j++)
    for (int i = -1; i <= 1; i++) {
      vec2 cell = floor(p) + vec2(float(i), float(j));
      vec2 h = fract(sin(vec2(dot(cell, vec2(127.1, 311.7)), dot(cell, vec2(269.5, 183.3)))) * 43758.5453);
      // whole branches move together, with a little flutter of each leaf on top
      float flutter = sin(uA * 2.0 + h.x * TAU) * 0.06;
      vec2 c = cell + 0.15 + h * 0.7 + sway + vec2(flutter, -flutter * 0.5);
      // the canopy decides where leaves grow: its gaps are where the sun comes through
      if (canopy(cell * 0.22) < dens) continue;
      float ang = h.y * TAU + flutter * 3.0;
      vec2 q = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * (p - c) / (0.85 + 0.6 * h.x);
      sh = max(sh, smoothstep(blur, -blur, leaf(q)));
    }
  return sh;
}
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  float plaster = loopFbm(p * 22.0, 0.0);
  vec3 wall = vec3(0.92, 0.88, 0.82) * (0.95 + 0.07 * plaster);
  vec2 sp = p * mat2(0.92, -0.38, 0.38, 0.92);
  float sun = smoothstep(1.25, 0.5, abs(sp.x + 0.05)) * smoothstep(1.0, 0.35, abs(sp.y));
  vec2 swayN = vec2(sin(uA) * 0.22 + sin(2.0 * uA + 1.3) * 0.08, cos(uA + 0.4) * 0.1);
  vec2 swayF = vec2(sin(uA + 2.0) * 0.12, sin(2.0 * uA) * 0.05);
  float near = leaves(sp * 6.0, swayN, 0.05, 0.4);
  float far = leaves(sp * 3.6 + 31.0, swayF, 0.2, 0.38);
  float shade = clamp(near + far * 0.65, 0.0, 1.0);
  vec3 lit = vec3(1.32, 1.1, 0.82), cool = vec3(0.6, 0.62, 0.7);
  vec3 col = wall * mix(cool, lit, sun * (1.0 - shade));
  col *= 1.0 - 0.22 * length(uv - 0.5);
  gl_FragColor = vec4(aces(col * 0.95) + grain(gl_FragCoord.xy) * 0.015, 1.0);
}
`}
    />
    <Shader
      id="water-caustics"
      when={shot === 'water-caustics'}
      w={width}
      h={height}
      resolution={1}
      uA={(t) => ((((t % max(1, loop)) + max(1, loop)) % max(1, loop)) / max(1, loop)) * PI * 2}
      frag={`
precision highp float;
uniform vec2 uRes;
uniform float uT;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return v;
}

uniform float uA;
const float TAU = 6.28318530718;
// value noise sampled on a circle through a third axis: periodic in the loop, smooth in space
float noise3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  float n = i.x + i.y * 57.0 + i.z * 113.0;
  #define H(o) fract(sin(n + o) * 43758.5453)
  return mix(mix(mix(H(0.0), H(1.0), u.x), mix(H(57.0), H(58.0), u.x), u.y),
             mix(mix(H(113.0), H(114.0), u.x), mix(H(170.0), H(171.0), u.x), u.y), u.z);
}
float loopNoise(vec2 p, float r) {
  // two samples whose time axes are a turn apart, blended so the field returns to where it started
  float k = uA / TAU;
  float a = noise3(vec3(p, k * r));
  float b = noise3(vec3(p, (k - 1.0) * r));
  return mix(a, b, smoothstep(0.0, 1.0, k));
}
float loopFbm(vec2 p, float r) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * loopNoise(p, r); p = p * 2.02 + 7.3; a *= 0.5; }
  return v;
}
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + uA * 0.0) * 43758.5453) - 0.5; }

float caustic(vec2 p, float ph) {
  // the classic iterated warp, its time run around a circle so it loops
  vec2 i = p;
  float c = 1.0, inten = 0.005;
  for (int n = 0; n < 5; n++) {
    // whole multiples of the phase (−2…2), so every layer comes back after one loop
    float t = ph * float(n - 2) + float(n) * 1.7;
    i = p + vec2(cos(t - i.x) + sin(t + i.y), sin(t - i.y) + cos(t + i.x));
    c += 1.0 / length(vec2(p.x / (sin(i.x + t) / inten), p.y / (cos(i.y + t) / inten)));
  }
  c /= 5.0;
  c = 1.17 - pow(c, 1.4);
  return pow(abs(c), 8.0);
}
void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  vec2 q = p * 2.2;
  // the floor's ripple refraction
  vec2 warp = vec2(loopNoise(q * 1.5, 1.0), loopNoise(q * 1.5 + 5.0, 1.0)) - 0.5;
  vec2 tp = p * 7.0 + warp * 0.25;
  vec2 g = abs(fract(tp) - 0.5);
  float grout = smoothstep(0.485, 0.5, max(g.x, g.y)) * 0.6;
  vec3 tile = mix(vec3(0.42, 0.72, 0.82), vec3(0.34, 0.6, 0.72), grout);
  vec2 cp = q * 3.0 + warp - 250.0;
  float c = caustic(cp, uA) * 0.6 + caustic(cp * 1.3 + 3.0, -uA + 1.0) * 0.4;
  vec3 col = tile * (0.55 + 0.25 * (1.0 - length(p) * 0.6)) + vec3(0.95, 1.0, 1.0) * clamp(c, 0.0, 1.6) * 1.1;
  col = mix(col, vec3(0.1, 0.4, 0.55), 0.12);
  gl_FragColor = vec4(aces(col * 1.1) + grain(gl_FragCoord.xy) * 0.012, 1.0);
}
`}
    />
    <Shader
      id="paper-light"
      when={shot === 'paper-light'}
      w={width}
      h={height}
      resolution={1}
      uA={(t) => ((((t % max(1, loop)) + max(1, loop)) % max(1, loop)) / max(1, loop)) * PI * 2}
      frag={`
precision highp float;
uniform vec2 uRes;
uniform float uT;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return v;
}

uniform float uA;
const float TAU = 6.28318530718;
// value noise sampled on a circle through a third axis: periodic in the loop, smooth in space
float noise3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  float n = i.x + i.y * 57.0 + i.z * 113.0;
  #define H(o) fract(sin(n + o) * 43758.5453)
  return mix(mix(mix(H(0.0), H(1.0), u.x), mix(H(57.0), H(58.0), u.x), u.y),
             mix(mix(H(113.0), H(114.0), u.x), mix(H(170.0), H(171.0), u.x), u.y), u.z);
}
float loopNoise(vec2 p, float r) {
  // two samples whose time axes are a turn apart, blended so the field returns to where it started
  float k = uA / TAU;
  float a = noise3(vec3(p, k * r));
  float b = noise3(vec3(p, (k - 1.0) * r));
  return mix(a, b, smoothstep(0.0, 1.0, k));
}
float loopFbm(vec2 p, float r) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * loopNoise(p, r); p = p * 2.02 + 7.3; a *= 0.5; }
  return v;
}
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + uA * 0.0) * 43758.5453) - 0.5; }

void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  // fibres: stretched high-frequency noise; tooth: fine grain
  float fib = loopFbm(vec2(p.x * 90.0, p.y * 30.0), 0.0);
  float tooth = loopFbm(p * 260.0, 0.0);
  // two soft folds, as a height field whose slope shades the light
  float f1 = 0.035 * exp(-pow((p.x * 0.8 + p.y * 0.6 - 0.12) * 7.0, 2.0));
  float f2 = -0.025 * exp(-pow((p.x * -0.5 + p.y * 0.86 + 0.2) * 6.0, 2.0));
  float hgt = f1 + f2 + (fib - 0.5) * 0.004 + (tooth - 0.5) * 0.002;
  vec2 e = vec2(1.0 / uRes.y, 0.0);
  // light from a window: its direction swings on the loop, its patch glides over the sheet
  vec3 L = normalize(vec3(cos(uA) * 0.6 - 0.2, sin(uA) * 0.35 + 0.5, 0.75));
  float hx = (0.035 * exp(-pow(((p.x + e.x) * 0.8 + p.y * 0.6 - 0.12) * 7.0, 2.0)) - 0.035 * exp(-pow((p.x * 0.8 + p.y * 0.6 - 0.12) * 7.0, 2.0))) / e.x
           + (-0.025 * exp(-pow(((p.x + e.x) * -0.5 + p.y * 0.86 + 0.2) * 6.0, 2.0)) + 0.025 * exp(-pow((p.x * -0.5 + p.y * 0.86 + 0.2) * 6.0, 2.0))) / e.x;
  float hy = (0.035 * exp(-pow((p.x * 0.8 + (p.y + e.x) * 0.6 - 0.12) * 7.0, 2.0)) - 0.035 * exp(-pow((p.x * 0.8 + p.y * 0.6 - 0.12) * 7.0, 2.0))) / e.x
           + (-0.025 * exp(-pow((p.x * -0.5 + (p.y + e.x) * 0.86 + 0.2) * 6.0, 2.0)) + 0.025 * exp(-pow((p.x * -0.5 + p.y * 0.86 + 0.2) * 6.0, 2.0))) / e.x;
  vec3 n = normalize(vec3(-hx - (fib - 0.5) * 0.6, -hy - (tooth - 0.5) * 0.6, 1.0));
  float diff = max(dot(n, L), 0.0);
  vec2 wc = vec2(cos(uA) * 0.35, sin(uA) * 0.18);
  float patch = smoothstep(0.85, 0.2, length((p - wc) * vec2(0.7, 1.0)));
  // the window's mullions as soft bars across the patch
  vec2 wp = (p - wc) * mat2(0.94, -0.34, 0.34, 0.94);
  float bars = smoothstep(0.02, 0.06, abs(wp.x)) * smoothstep(0.015, 0.05, abs(wp.y + 0.05));
  vec3 paper = vec3(0.95, 0.93, 0.88) * (0.97 + 0.05 * fib);
  vec3 col = paper * (0.48 + 0.22 * diff + 0.75 * patch * bars * diff) * mix(vec3(0.96, 0.97, 1.0), vec3(1.06, 1.0, 0.92), patch * bars);
  col *= 1.0 - 0.3 * pow(length(uv - 0.5), 2.0);
  gl_FragColor = vec4(aces(col * 1.05) + grain(gl_FragCoord.xy) * 0.012, 1.0);
}
`}
    />
    <Shader
      id="bokeh-night"
      when={shot === 'bokeh-night'}
      w={width}
      h={height}
      resolution={1}
      uA={(t) => ((((t % max(1, loop)) + max(1, loop)) % max(1, loop)) / max(1, loop)) * PI * 2}
      frag={`
precision highp float;
uniform vec2 uRes;
uniform float uT;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return v;
}

uniform float uA;
const float TAU = 6.28318530718;
// value noise sampled on a circle through a third axis: periodic in the loop, smooth in space
float noise3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  float n = i.x + i.y * 57.0 + i.z * 113.0;
  #define H(o) fract(sin(n + o) * 43758.5453)
  return mix(mix(mix(H(0.0), H(1.0), u.x), mix(H(57.0), H(58.0), u.x), u.y),
             mix(mix(H(113.0), H(114.0), u.x), mix(H(170.0), H(171.0), u.x), u.y), u.z);
}
float loopNoise(vec2 p, float r) {
  // two samples whose time axes are a turn apart, blended so the field returns to where it started
  float k = uA / TAU;
  float a = noise3(vec3(p, k * r));
  float b = noise3(vec3(p, (k - 1.0) * r));
  return mix(a, b, smoothstep(0.0, 1.0, k));
}
float loopFbm(vec2 p, float r) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * loopNoise(p, r); p = p * 2.02 + 7.3; a *= 0.5; }
  return v;
}
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + uA * 0.0) * 43758.5453) - 0.5; }

void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  vec3 col = mix(vec3(0.012, 0.015, 0.03), vec3(0.04, 0.035, 0.06), p.y + 0.5);
  for (int i = 0; i < 70; i++) {
    float fi = float(i);
    vec4 h = fract(sin(vec4(fi * 12.989, fi * 78.233, fi * 37.719, fi * 4.581)) * 43758.5453);
    float depth = h.z;
    vec2 c = (h.xy - 0.5) * vec2(2.0, 1.15);
    c += vec2(cos(uA + h.w * TAU), sin(uA + h.x * TAU)) * (0.01 + 0.03 * depth);
    float r = mix(0.012, 0.1, depth * depth * depth);
    float d = length(p - c);
    // a disc with a brighter rim and a soft edge, like a lens's out-of-focus highlight
    float disc = smoothstep(r, r * 0.9, d);
    float rim = smoothstep(r * 0.75, r, d) * disc;
    vec3 tint = mix(vec3(1.0, 0.62, 0.28), vec3(0.4, 0.62, 1.0), step(0.62, h.w));
    tint = mix(tint, vec3(1.0, 0.9, 0.75), step(0.85, h.y));
    float tw = 0.75 + 0.25 * sin(float(1 + int(h.x * 3.0)) * uA + h.z * TAU);
    col += tint * (disc * 0.2 + rim * 0.14) * tw * mix(1.3, 0.35, depth);
  }
  gl_FragColor = vec4(aces(col * 1.3) + grain(gl_FragCoord.xy) * 0.02, 1.0);
}
`}
    />
  </Group>
);
