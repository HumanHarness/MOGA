// The render node this extension adds: a `<Shader>` of MOGA (docs/decisions/nodes.md), drawn by the engine on the stage and
// in every export. Each `uniform` is an attribute of the element, so the person can keyframe it like any other, and the
// file needs nothing of the extension once it is there. `uT` is the element's own time, so a frame always draws alike.
export type Look = { height: number; flow: number; detail: number; glow: number; low: string; high: string };

const CURTAIN = /* glsl */ `float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float curtain(vec2 uv, float k, float t) {
  float bend = noise(vec2(uv.x * uDetail + k * 7.3, t * 0.35 + k)) + 0.5 * noise(vec2(uv.x * uDetail * 2.7 - t * 0.2, k * 3.1));
  float foot = 0.18 + 0.28 * bend + 0.06 * k;
  float up = (uv.y - foot) / max(uHeight, 0.01);
  float ray = 0.55 + 0.45 * noise(vec2(uv.x * uDetail * 14.0 + k * 11.0, t * 0.9));
  return smoothstep(-0.03, 0.02, up) * exp(-3.2 * max(up, 0.0)) * ray;
}
`;
export const FRAG = `uniform float uHeight;
uniform float uFlow;
uniform float uDetail;
uniform float uGlow;
uniform vec3 uLow;
uniform vec3 uHigh;
${CURTAIN}void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float t = uT * uFlow;
  float light = 0.0;
  vec3 c = vec3(0.0);
  for (int k = 0; k < 3; k++) {
    float a = curtain(uv, float(k), t) * (1.0 - 0.25 * float(k));
    c += mix(uLow, uHigh, clamp((uv.y - 0.25) * 1.6, 0.0, 1.0)) * a;
    light += a;
  }
  float alpha = clamp(light * uGlow, 0.0, 1.0);
  gl_FragColor = vec4(min(c * uGlow, vec3(alpha)), alpha);
}
`;

/** The same picture for the panel, in the language NSH's shaders are written in. */
export const PREVIEW = `struct Uniforms { height: f32, flow: f32, detail: f32, glow: f32, low: vec4f, high: vec4f }
fn hash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn noise(p: vec2f) -> f32 {
  let i = floor(p);
  var f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2f(1.0, 0.0)), f.x), mix(hash(i + vec2f(0.0, 1.0)), hash(i + vec2f(1.0, 1.0)), f.x), f.y);
}
fn curtain(uv: vec2f, k: f32, t: f32) -> f32 {
  let d = uniforms.detail;
  let bend = noise(vec2f(uv.x * d + k * 7.3, t * 0.35 + k)) + 0.5 * noise(vec2f(uv.x * d * 2.7 - t * 0.2, k * 3.1));
  let foot = 0.18 + 0.28 * bend + 0.06 * k;
  let up = (uv.y - foot) / max(uniforms.height, 0.01);
  let ray = 0.55 + 0.45 * noise(vec2f(uv.x * d * 14.0 + k * 11.0, t * 0.9));
  return smoothstep(-0.03, 0.02, up) * exp(-3.2 * max(up, 0.0)) * ray;
}
fn shade(at: vec2f) -> vec4f {
  let uv = vec2f(at.x, 1.0 - at.y);
  let t = nsh.time * uniforms.flow;
  var c = vec3f(0.0);
  for (var k = 0; k < 3; k++) {
    let a = curtain(uv, f32(k), t) * (1.0 - 0.25 * f32(k));
    c += mix(uniforms.low.rgb, uniforms.high.rgb, clamp((uv.y - 0.25) * 1.6, 0.0, 1.0)) * a;
  }
  return vec4f(vec3f(0.03, 0.035, 0.07) + min(c * uniforms.glow, vec3f(1.0)), 1.0);
}
`;

export const NAMES = { height: 'uHeight', flow: 'uFlow', detail: 'uDetail', glow: 'uGlow', low: 'uLow', high: 'uHigh' } as const;
export const source = (v: number | string) => (typeof v === 'number' ? `{${Number(v.toFixed(3))}}` : JSON.stringify(v));
/** The element's attributes, as the file writes them: as large as the picture. */
export const attrs = (look: Look, width: number, height: number): Record<string, string> => ({
  x: `{${width / 2}}`,
  y: `{${height / 2}}`,
  w: `{${width}}`,
  h: `{${height}}`,
  ...Object.fromEntries(Object.entries(NAMES).map(([k, name]) => [name, source(look[k as keyof Look])])),
  frag: '{`' + FRAG + '`}',
});
/** The look an aurora in the file has, and the ones of its values the person animated. */
export function read(have: Record<string, string>, none: Look): { look: Look; held: string[] } {
  const held: string[] = [];
  const look = { ...none } as Record<string, number | string>;
  for (const [k, name] of Object.entries(NAMES)) {
    const inner = (have[name] ?? '').replace(/^\{|\}$/g, '');
    if (inner.startsWith('"')) look[k] = inner.slice(1, -1);
    else if (inner !== '' && Number.isFinite(Number(inner))) look[k] = Number(inner);
    else if (inner !== '') held.push(k);
  }
  return { look: look as Look, held };
}
