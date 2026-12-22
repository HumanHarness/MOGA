// <ink-reveal> (examples/transitions/components/ink-reveal), written by generate/ink-reveal.ts: ink blooms across the
// frame. Drops land one after another (seeded, so every render matches), spread and run together like ink in water
// until the frame is one colour; the cut happens under it, then the ink is eaten away by blooms of the new shot, which
// run together the same way. Place it over the whole frame, on top, centred on the cut (about 1.2 s, the cut at its
// middle).
//
// The stage's distance field, a smooth minimum of the drops' distances (bridging drops closer than 96 px) cut to an edge
// one pixel wide, is the same fragment shader here. Its drops come in as uniform arrays worked out by expressions with
// the stage's hash: where each lands (uX, uY), its radius in (uI) and out (uO), and whether it has reached the far
// corner (uF: the ink is whole). Each is a vec4 array read at .x: an array of floats does not validate in a uniform buffer. `progress` below 0 runs on the element's clock; keyed 0 → 1 it covers and 1 → 2 it
// uncovers.
// prettier-ignore
export const meta = {"preview":{"duration":2.4}};
export const params = {
  drops: { type: 'number', default: 9, min: 3, max: 24, group: 'Look' },
  seed: { type: 'number', default: 7, group: 'Look' },
  palette: { type: 'string', default: 'primary', group: 'Look' },
  hold: { type: 'number', default: 0.06, min: 0, max: 0.5, group: 'Timing' },
  progress: { type: 'number', default: -1, min: -1, max: 2, group: 'Timing' },
};

export default () => (
  <Shader
    id="ink"
    w={1920}
    h={1080}
    resolution={1}
    uCol={
      palette === 'tertiary'
        ? '{md.sys.color.tertiary}'
        : palette === 'secondary'
          ? '{md.sys.color.secondary}'
          : palette === 'inverse'
            ? '{md.sys.color.inverse-surface}'
            : palette === 'surface'
              ? '{md.sys.color.surface-container-highest}'
              : '{md.sys.color.primary}'
    }
    uX_0={(t) => {
      const s = round(seed);
      const x = 0.42 + 0.16 * hash(s, 1);
      const y = 0.4 + 0.2 * hash(s, 3);
      const at = 0;
      const size = 0.7 + 0.6 * hash(s + 0, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 0 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return x * 1920;
    }}
    uY_0={(t) => {
      const s = round(seed);
      const x = 0.42 + 0.16 * hash(s, 1);
      const y = 0.4 + 0.2 * hash(s, 3);
      const at = 0;
      const size = 0.7 + 0.6 * hash(s + 0, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 0 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return y * 1080;
    }}
    uI_0={(t) => {
      const s = round(seed);
      const x = 0.42 + 0.16 * hash(s, 1);
      const y = 0.4 + 0.2 * hash(s, 3);
      const at = 0;
      const size = 0.7 + 0.6 * hash(s + 0, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 0 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * ink;
    }}
    uO_0={(t) => {
      const s = round(seed);
      const x = 0.42 + 0.16 * hash(s, 1);
      const y = 0.4 + 0.2 * hash(s, 3);
      const at = 0;
      const size = 0.7 + 0.6 * hash(s + 0, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 0 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * hole;
    }}
    uF_0={(t) => {
      const s = round(seed);
      const x = 0.42 + 0.16 * hash(s, 1);
      const y = 0.4 + 0.2 * hash(s, 3);
      const at = 0;
      const size = 0.7 + 0.6 * hash(s + 0, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 0 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * (ink >= reach / 1.08 ? 1 : 0);
    }}
    uX_1={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 1, 2);
      const y = 0.05 + 0.9 * hash(s + 1, 4);
      const at = 0.5 * hash(s + 1, 5);
      const size = 0.7 + 0.6 * hash(s + 1, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 1 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return x * 1920;
    }}
    uY_1={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 1, 2);
      const y = 0.05 + 0.9 * hash(s + 1, 4);
      const at = 0.5 * hash(s + 1, 5);
      const size = 0.7 + 0.6 * hash(s + 1, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 1 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return y * 1080;
    }}
    uI_1={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 1, 2);
      const y = 0.05 + 0.9 * hash(s + 1, 4);
      const at = 0.5 * hash(s + 1, 5);
      const size = 0.7 + 0.6 * hash(s + 1, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 1 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * ink;
    }}
    uO_1={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 1, 2);
      const y = 0.05 + 0.9 * hash(s + 1, 4);
      const at = 0.5 * hash(s + 1, 5);
      const size = 0.7 + 0.6 * hash(s + 1, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 1 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * hole;
    }}
    uF_1={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 1, 2);
      const y = 0.05 + 0.9 * hash(s + 1, 4);
      const at = 0.5 * hash(s + 1, 5);
      const size = 0.7 + 0.6 * hash(s + 1, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 1 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * (ink >= reach / 1.08 ? 1 : 0);
    }}
    uX_2={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 2, 2);
      const y = 0.05 + 0.9 * hash(s + 2, 4);
      const at = 0.5 * hash(s + 2, 5);
      const size = 0.7 + 0.6 * hash(s + 2, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 2 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return x * 1920;
    }}
    uY_2={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 2, 2);
      const y = 0.05 + 0.9 * hash(s + 2, 4);
      const at = 0.5 * hash(s + 2, 5);
      const size = 0.7 + 0.6 * hash(s + 2, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 2 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return y * 1080;
    }}
    uI_2={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 2, 2);
      const y = 0.05 + 0.9 * hash(s + 2, 4);
      const at = 0.5 * hash(s + 2, 5);
      const size = 0.7 + 0.6 * hash(s + 2, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 2 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * ink;
    }}
    uO_2={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 2, 2);
      const y = 0.05 + 0.9 * hash(s + 2, 4);
      const at = 0.5 * hash(s + 2, 5);
      const size = 0.7 + 0.6 * hash(s + 2, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 2 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * hole;
    }}
    uF_2={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 2, 2);
      const y = 0.05 + 0.9 * hash(s + 2, 4);
      const at = 0.5 * hash(s + 2, 5);
      const size = 0.7 + 0.6 * hash(s + 2, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 2 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * (ink >= reach / 1.08 ? 1 : 0);
    }}
    uX_3={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 3, 2);
      const y = 0.05 + 0.9 * hash(s + 3, 4);
      const at = 0.5 * hash(s + 3, 5);
      const size = 0.7 + 0.6 * hash(s + 3, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 3 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return x * 1920;
    }}
    uY_3={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 3, 2);
      const y = 0.05 + 0.9 * hash(s + 3, 4);
      const at = 0.5 * hash(s + 3, 5);
      const size = 0.7 + 0.6 * hash(s + 3, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 3 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return y * 1080;
    }}
    uI_3={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 3, 2);
      const y = 0.05 + 0.9 * hash(s + 3, 4);
      const at = 0.5 * hash(s + 3, 5);
      const size = 0.7 + 0.6 * hash(s + 3, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 3 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * ink;
    }}
    uO_3={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 3, 2);
      const y = 0.05 + 0.9 * hash(s + 3, 4);
      const at = 0.5 * hash(s + 3, 5);
      const size = 0.7 + 0.6 * hash(s + 3, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 3 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * hole;
    }}
    uF_3={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 3, 2);
      const y = 0.05 + 0.9 * hash(s + 3, 4);
      const at = 0.5 * hash(s + 3, 5);
      const size = 0.7 + 0.6 * hash(s + 3, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 3 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * (ink >= reach / 1.08 ? 1 : 0);
    }}
    uX_4={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 4, 2);
      const y = 0.05 + 0.9 * hash(s + 4, 4);
      const at = 0.5 * hash(s + 4, 5);
      const size = 0.7 + 0.6 * hash(s + 4, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 4 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return x * 1920;
    }}
    uY_4={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 4, 2);
      const y = 0.05 + 0.9 * hash(s + 4, 4);
      const at = 0.5 * hash(s + 4, 5);
      const size = 0.7 + 0.6 * hash(s + 4, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 4 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return y * 1080;
    }}
    uI_4={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 4, 2);
      const y = 0.05 + 0.9 * hash(s + 4, 4);
      const at = 0.5 * hash(s + 4, 5);
      const size = 0.7 + 0.6 * hash(s + 4, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 4 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * ink;
    }}
    uO_4={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 4, 2);
      const y = 0.05 + 0.9 * hash(s + 4, 4);
      const at = 0.5 * hash(s + 4, 5);
      const size = 0.7 + 0.6 * hash(s + 4, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 4 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * hole;
    }}
    uF_4={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 4, 2);
      const y = 0.05 + 0.9 * hash(s + 4, 4);
      const at = 0.5 * hash(s + 4, 5);
      const size = 0.7 + 0.6 * hash(s + 4, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 4 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * (ink >= reach / 1.08 ? 1 : 0);
    }}
    uX_5={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 5, 2);
      const y = 0.05 + 0.9 * hash(s + 5, 4);
      const at = 0.5 * hash(s + 5, 5);
      const size = 0.7 + 0.6 * hash(s + 5, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 5 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return x * 1920;
    }}
    uY_5={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 5, 2);
      const y = 0.05 + 0.9 * hash(s + 5, 4);
      const at = 0.5 * hash(s + 5, 5);
      const size = 0.7 + 0.6 * hash(s + 5, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 5 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return y * 1080;
    }}
    uI_5={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 5, 2);
      const y = 0.05 + 0.9 * hash(s + 5, 4);
      const at = 0.5 * hash(s + 5, 5);
      const size = 0.7 + 0.6 * hash(s + 5, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 5 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * ink;
    }}
    uO_5={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 5, 2);
      const y = 0.05 + 0.9 * hash(s + 5, 4);
      const at = 0.5 * hash(s + 5, 5);
      const size = 0.7 + 0.6 * hash(s + 5, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 5 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * hole;
    }}
    uF_5={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 5, 2);
      const y = 0.05 + 0.9 * hash(s + 5, 4);
      const at = 0.5 * hash(s + 5, 5);
      const size = 0.7 + 0.6 * hash(s + 5, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 5 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * (ink >= reach / 1.08 ? 1 : 0);
    }}
    uX_6={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 6, 2);
      const y = 0.05 + 0.9 * hash(s + 6, 4);
      const at = 0.5 * hash(s + 6, 5);
      const size = 0.7 + 0.6 * hash(s + 6, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 6 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return x * 1920;
    }}
    uY_6={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 6, 2);
      const y = 0.05 + 0.9 * hash(s + 6, 4);
      const at = 0.5 * hash(s + 6, 5);
      const size = 0.7 + 0.6 * hash(s + 6, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 6 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return y * 1080;
    }}
    uI_6={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 6, 2);
      const y = 0.05 + 0.9 * hash(s + 6, 4);
      const at = 0.5 * hash(s + 6, 5);
      const size = 0.7 + 0.6 * hash(s + 6, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 6 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * ink;
    }}
    uO_6={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 6, 2);
      const y = 0.05 + 0.9 * hash(s + 6, 4);
      const at = 0.5 * hash(s + 6, 5);
      const size = 0.7 + 0.6 * hash(s + 6, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 6 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * hole;
    }}
    uF_6={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 6, 2);
      const y = 0.05 + 0.9 * hash(s + 6, 4);
      const at = 0.5 * hash(s + 6, 5);
      const size = 0.7 + 0.6 * hash(s + 6, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 6 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * (ink >= reach / 1.08 ? 1 : 0);
    }}
    uX_7={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 7, 2);
      const y = 0.05 + 0.9 * hash(s + 7, 4);
      const at = 0.5 * hash(s + 7, 5);
      const size = 0.7 + 0.6 * hash(s + 7, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 7 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return x * 1920;
    }}
    uY_7={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 7, 2);
      const y = 0.05 + 0.9 * hash(s + 7, 4);
      const at = 0.5 * hash(s + 7, 5);
      const size = 0.7 + 0.6 * hash(s + 7, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 7 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return y * 1080;
    }}
    uI_7={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 7, 2);
      const y = 0.05 + 0.9 * hash(s + 7, 4);
      const at = 0.5 * hash(s + 7, 5);
      const size = 0.7 + 0.6 * hash(s + 7, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 7 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * ink;
    }}
    uO_7={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 7, 2);
      const y = 0.05 + 0.9 * hash(s + 7, 4);
      const at = 0.5 * hash(s + 7, 5);
      const size = 0.7 + 0.6 * hash(s + 7, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 7 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * hole;
    }}
    uF_7={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 7, 2);
      const y = 0.05 + 0.9 * hash(s + 7, 4);
      const at = 0.5 * hash(s + 7, 5);
      const size = 0.7 + 0.6 * hash(s + 7, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 7 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * (ink >= reach / 1.08 ? 1 : 0);
    }}
    uX_8={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 8, 2);
      const y = 0.05 + 0.9 * hash(s + 8, 4);
      const at = 0.5 * hash(s + 8, 5);
      const size = 0.7 + 0.6 * hash(s + 8, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 8 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return x * 1920;
    }}
    uY_8={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 8, 2);
      const y = 0.05 + 0.9 * hash(s + 8, 4);
      const at = 0.5 * hash(s + 8, 5);
      const size = 0.7 + 0.6 * hash(s + 8, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 8 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return y * 1080;
    }}
    uI_8={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 8, 2);
      const y = 0.05 + 0.9 * hash(s + 8, 4);
      const at = 0.5 * hash(s + 8, 5);
      const size = 0.7 + 0.6 * hash(s + 8, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 8 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * ink;
    }}
    uO_8={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 8, 2);
      const y = 0.05 + 0.9 * hash(s + 8, 4);
      const at = 0.5 * hash(s + 8, 5);
      const size = 0.7 + 0.6 * hash(s + 8, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 8 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * hole;
    }}
    uF_8={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 8, 2);
      const y = 0.05 + 0.9 * hash(s + 8, 4);
      const at = 0.5 * hash(s + 8, 5);
      const size = 0.7 + 0.6 * hash(s + 8, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 8 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * (ink >= reach / 1.08 ? 1 : 0);
    }}
    uX_9={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 9, 2);
      const y = 0.05 + 0.9 * hash(s + 9, 4);
      const at = 0.5 * hash(s + 9, 5);
      const size = 0.7 + 0.6 * hash(s + 9, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 9 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return x * 1920;
    }}
    uY_9={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 9, 2);
      const y = 0.05 + 0.9 * hash(s + 9, 4);
      const at = 0.5 * hash(s + 9, 5);
      const size = 0.7 + 0.6 * hash(s + 9, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 9 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return y * 1080;
    }}
    uI_9={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 9, 2);
      const y = 0.05 + 0.9 * hash(s + 9, 4);
      const at = 0.5 * hash(s + 9, 5);
      const size = 0.7 + 0.6 * hash(s + 9, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 9 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * ink;
    }}
    uO_9={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 9, 2);
      const y = 0.05 + 0.9 * hash(s + 9, 4);
      const at = 0.5 * hash(s + 9, 5);
      const size = 0.7 + 0.6 * hash(s + 9, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 9 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * hole;
    }}
    uF_9={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 9, 2);
      const y = 0.05 + 0.9 * hash(s + 9, 4);
      const at = 0.5 * hash(s + 9, 5);
      const size = 0.7 + 0.6 * hash(s + 9, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 9 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * (ink >= reach / 1.08 ? 1 : 0);
    }}
    uX_10={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 10, 2);
      const y = 0.05 + 0.9 * hash(s + 10, 4);
      const at = 0.5 * hash(s + 10, 5);
      const size = 0.7 + 0.6 * hash(s + 10, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 10 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return x * 1920;
    }}
    uY_10={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 10, 2);
      const y = 0.05 + 0.9 * hash(s + 10, 4);
      const at = 0.5 * hash(s + 10, 5);
      const size = 0.7 + 0.6 * hash(s + 10, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 10 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return y * 1080;
    }}
    uI_10={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 10, 2);
      const y = 0.05 + 0.9 * hash(s + 10, 4);
      const at = 0.5 * hash(s + 10, 5);
      const size = 0.7 + 0.6 * hash(s + 10, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 10 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * ink;
    }}
    uO_10={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 10, 2);
      const y = 0.05 + 0.9 * hash(s + 10, 4);
      const at = 0.5 * hash(s + 10, 5);
      const size = 0.7 + 0.6 * hash(s + 10, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 10 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * hole;
    }}
    uF_10={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 10, 2);
      const y = 0.05 + 0.9 * hash(s + 10, 4);
      const at = 0.5 * hash(s + 10, 5);
      const size = 0.7 + 0.6 * hash(s + 10, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 10 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * (ink >= reach / 1.08 ? 1 : 0);
    }}
    uX_11={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 11, 2);
      const y = 0.05 + 0.9 * hash(s + 11, 4);
      const at = 0.5 * hash(s + 11, 5);
      const size = 0.7 + 0.6 * hash(s + 11, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 11 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return x * 1920;
    }}
    uY_11={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 11, 2);
      const y = 0.05 + 0.9 * hash(s + 11, 4);
      const at = 0.5 * hash(s + 11, 5);
      const size = 0.7 + 0.6 * hash(s + 11, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 11 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return y * 1080;
    }}
    uI_11={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 11, 2);
      const y = 0.05 + 0.9 * hash(s + 11, 4);
      const at = 0.5 * hash(s + 11, 5);
      const size = 0.7 + 0.6 * hash(s + 11, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 11 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * ink;
    }}
    uO_11={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 11, 2);
      const y = 0.05 + 0.9 * hash(s + 11, 4);
      const at = 0.5 * hash(s + 11, 5);
      const size = 0.7 + 0.6 * hash(s + 11, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 11 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * hole;
    }}
    uF_11={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 11, 2);
      const y = 0.05 + 0.9 * hash(s + 11, 4);
      const at = 0.5 * hash(s + 11, 5);
      const size = 0.7 + 0.6 * hash(s + 11, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 11 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * (ink >= reach / 1.08 ? 1 : 0);
    }}
    uX_12={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 12, 2);
      const y = 0.05 + 0.9 * hash(s + 12, 4);
      const at = 0.5 * hash(s + 12, 5);
      const size = 0.7 + 0.6 * hash(s + 12, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 12 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return x * 1920;
    }}
    uY_12={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 12, 2);
      const y = 0.05 + 0.9 * hash(s + 12, 4);
      const at = 0.5 * hash(s + 12, 5);
      const size = 0.7 + 0.6 * hash(s + 12, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 12 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return y * 1080;
    }}
    uI_12={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 12, 2);
      const y = 0.05 + 0.9 * hash(s + 12, 4);
      const at = 0.5 * hash(s + 12, 5);
      const size = 0.7 + 0.6 * hash(s + 12, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 12 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * ink;
    }}
    uO_12={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 12, 2);
      const y = 0.05 + 0.9 * hash(s + 12, 4);
      const at = 0.5 * hash(s + 12, 5);
      const size = 0.7 + 0.6 * hash(s + 12, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 12 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * hole;
    }}
    uF_12={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 12, 2);
      const y = 0.05 + 0.9 * hash(s + 12, 4);
      const at = 0.5 * hash(s + 12, 5);
      const size = 0.7 + 0.6 * hash(s + 12, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 12 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * (ink >= reach / 1.08 ? 1 : 0);
    }}
    uX_13={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 13, 2);
      const y = 0.05 + 0.9 * hash(s + 13, 4);
      const at = 0.5 * hash(s + 13, 5);
      const size = 0.7 + 0.6 * hash(s + 13, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 13 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return x * 1920;
    }}
    uY_13={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 13, 2);
      const y = 0.05 + 0.9 * hash(s + 13, 4);
      const at = 0.5 * hash(s + 13, 5);
      const size = 0.7 + 0.6 * hash(s + 13, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 13 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return y * 1080;
    }}
    uI_13={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 13, 2);
      const y = 0.05 + 0.9 * hash(s + 13, 4);
      const at = 0.5 * hash(s + 13, 5);
      const size = 0.7 + 0.6 * hash(s + 13, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 13 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * ink;
    }}
    uO_13={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 13, 2);
      const y = 0.05 + 0.9 * hash(s + 13, 4);
      const at = 0.5 * hash(s + 13, 5);
      const size = 0.7 + 0.6 * hash(s + 13, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 13 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * hole;
    }}
    uF_13={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 13, 2);
      const y = 0.05 + 0.9 * hash(s + 13, 4);
      const at = 0.5 * hash(s + 13, 5);
      const size = 0.7 + 0.6 * hash(s + 13, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 13 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * (ink >= reach / 1.08 ? 1 : 0);
    }}
    uX_14={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 14, 2);
      const y = 0.05 + 0.9 * hash(s + 14, 4);
      const at = 0.5 * hash(s + 14, 5);
      const size = 0.7 + 0.6 * hash(s + 14, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 14 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return x * 1920;
    }}
    uY_14={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 14, 2);
      const y = 0.05 + 0.9 * hash(s + 14, 4);
      const at = 0.5 * hash(s + 14, 5);
      const size = 0.7 + 0.6 * hash(s + 14, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 14 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return y * 1080;
    }}
    uI_14={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 14, 2);
      const y = 0.05 + 0.9 * hash(s + 14, 4);
      const at = 0.5 * hash(s + 14, 5);
      const size = 0.7 + 0.6 * hash(s + 14, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 14 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * ink;
    }}
    uO_14={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 14, 2);
      const y = 0.05 + 0.9 * hash(s + 14, 4);
      const at = 0.5 * hash(s + 14, 5);
      const size = 0.7 + 0.6 * hash(s + 14, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 14 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * hole;
    }}
    uF_14={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 14, 2);
      const y = 0.05 + 0.9 * hash(s + 14, 4);
      const at = 0.5 * hash(s + 14, 5);
      const size = 0.7 + 0.6 * hash(s + 14, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 14 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * (ink >= reach / 1.08 ? 1 : 0);
    }}
    uX_15={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 15, 2);
      const y = 0.05 + 0.9 * hash(s + 15, 4);
      const at = 0.5 * hash(s + 15, 5);
      const size = 0.7 + 0.6 * hash(s + 15, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 15 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return x * 1920;
    }}
    uY_15={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 15, 2);
      const y = 0.05 + 0.9 * hash(s + 15, 4);
      const at = 0.5 * hash(s + 15, 5);
      const size = 0.7 + 0.6 * hash(s + 15, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 15 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return y * 1080;
    }}
    uI_15={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 15, 2);
      const y = 0.05 + 0.9 * hash(s + 15, 4);
      const at = 0.5 * hash(s + 15, 5);
      const size = 0.7 + 0.6 * hash(s + 15, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 15 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * ink;
    }}
    uO_15={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 15, 2);
      const y = 0.05 + 0.9 * hash(s + 15, 4);
      const at = 0.5 * hash(s + 15, 5);
      const size = 0.7 + 0.6 * hash(s + 15, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 15 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * hole;
    }}
    uF_15={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 15, 2);
      const y = 0.05 + 0.9 * hash(s + 15, 4);
      const at = 0.5 * hash(s + 15, 5);
      const size = 0.7 + 0.6 * hash(s + 15, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 15 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * (ink >= reach / 1.08 ? 1 : 0);
    }}
    uX_16={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 16, 2);
      const y = 0.05 + 0.9 * hash(s + 16, 4);
      const at = 0.5 * hash(s + 16, 5);
      const size = 0.7 + 0.6 * hash(s + 16, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 16 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return x * 1920;
    }}
    uY_16={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 16, 2);
      const y = 0.05 + 0.9 * hash(s + 16, 4);
      const at = 0.5 * hash(s + 16, 5);
      const size = 0.7 + 0.6 * hash(s + 16, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 16 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return y * 1080;
    }}
    uI_16={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 16, 2);
      const y = 0.05 + 0.9 * hash(s + 16, 4);
      const at = 0.5 * hash(s + 16, 5);
      const size = 0.7 + 0.6 * hash(s + 16, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 16 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * ink;
    }}
    uO_16={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 16, 2);
      const y = 0.05 + 0.9 * hash(s + 16, 4);
      const at = 0.5 * hash(s + 16, 5);
      const size = 0.7 + 0.6 * hash(s + 16, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 16 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * hole;
    }}
    uF_16={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 16, 2);
      const y = 0.05 + 0.9 * hash(s + 16, 4);
      const at = 0.5 * hash(s + 16, 5);
      const size = 0.7 + 0.6 * hash(s + 16, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 16 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * (ink >= reach / 1.08 ? 1 : 0);
    }}
    uX_17={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 17, 2);
      const y = 0.05 + 0.9 * hash(s + 17, 4);
      const at = 0.5 * hash(s + 17, 5);
      const size = 0.7 + 0.6 * hash(s + 17, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 17 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return x * 1920;
    }}
    uY_17={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 17, 2);
      const y = 0.05 + 0.9 * hash(s + 17, 4);
      const at = 0.5 * hash(s + 17, 5);
      const size = 0.7 + 0.6 * hash(s + 17, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 17 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return y * 1080;
    }}
    uI_17={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 17, 2);
      const y = 0.05 + 0.9 * hash(s + 17, 4);
      const at = 0.5 * hash(s + 17, 5);
      const size = 0.7 + 0.6 * hash(s + 17, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 17 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * ink;
    }}
    uO_17={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 17, 2);
      const y = 0.05 + 0.9 * hash(s + 17, 4);
      const at = 0.5 * hash(s + 17, 5);
      const size = 0.7 + 0.6 * hash(s + 17, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 17 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * hole;
    }}
    uF_17={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 17, 2);
      const y = 0.05 + 0.9 * hash(s + 17, 4);
      const at = 0.5 * hash(s + 17, 5);
      const size = 0.7 + 0.6 * hash(s + 17, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 17 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * (ink >= reach / 1.08 ? 1 : 0);
    }}
    uX_18={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 18, 2);
      const y = 0.05 + 0.9 * hash(s + 18, 4);
      const at = 0.5 * hash(s + 18, 5);
      const size = 0.7 + 0.6 * hash(s + 18, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 18 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return x * 1920;
    }}
    uY_18={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 18, 2);
      const y = 0.05 + 0.9 * hash(s + 18, 4);
      const at = 0.5 * hash(s + 18, 5);
      const size = 0.7 + 0.6 * hash(s + 18, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 18 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return y * 1080;
    }}
    uI_18={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 18, 2);
      const y = 0.05 + 0.9 * hash(s + 18, 4);
      const at = 0.5 * hash(s + 18, 5);
      const size = 0.7 + 0.6 * hash(s + 18, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 18 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * ink;
    }}
    uO_18={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 18, 2);
      const y = 0.05 + 0.9 * hash(s + 18, 4);
      const at = 0.5 * hash(s + 18, 5);
      const size = 0.7 + 0.6 * hash(s + 18, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 18 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * hole;
    }}
    uF_18={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 18, 2);
      const y = 0.05 + 0.9 * hash(s + 18, 4);
      const at = 0.5 * hash(s + 18, 5);
      const size = 0.7 + 0.6 * hash(s + 18, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 18 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * (ink >= reach / 1.08 ? 1 : 0);
    }}
    uX_19={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 19, 2);
      const y = 0.05 + 0.9 * hash(s + 19, 4);
      const at = 0.5 * hash(s + 19, 5);
      const size = 0.7 + 0.6 * hash(s + 19, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 19 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return x * 1920;
    }}
    uY_19={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 19, 2);
      const y = 0.05 + 0.9 * hash(s + 19, 4);
      const at = 0.5 * hash(s + 19, 5);
      const size = 0.7 + 0.6 * hash(s + 19, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 19 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return y * 1080;
    }}
    uI_19={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 19, 2);
      const y = 0.05 + 0.9 * hash(s + 19, 4);
      const at = 0.5 * hash(s + 19, 5);
      const size = 0.7 + 0.6 * hash(s + 19, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 19 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * ink;
    }}
    uO_19={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 19, 2);
      const y = 0.05 + 0.9 * hash(s + 19, 4);
      const at = 0.5 * hash(s + 19, 5);
      const size = 0.7 + 0.6 * hash(s + 19, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 19 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * hole;
    }}
    uF_19={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 19, 2);
      const y = 0.05 + 0.9 * hash(s + 19, 4);
      const at = 0.5 * hash(s + 19, 5);
      const size = 0.7 + 0.6 * hash(s + 19, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 19 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * (ink >= reach / 1.08 ? 1 : 0);
    }}
    uX_20={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 20, 2);
      const y = 0.05 + 0.9 * hash(s + 20, 4);
      const at = 0.5 * hash(s + 20, 5);
      const size = 0.7 + 0.6 * hash(s + 20, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 20 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return x * 1920;
    }}
    uY_20={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 20, 2);
      const y = 0.05 + 0.9 * hash(s + 20, 4);
      const at = 0.5 * hash(s + 20, 5);
      const size = 0.7 + 0.6 * hash(s + 20, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 20 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return y * 1080;
    }}
    uI_20={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 20, 2);
      const y = 0.05 + 0.9 * hash(s + 20, 4);
      const at = 0.5 * hash(s + 20, 5);
      const size = 0.7 + 0.6 * hash(s + 20, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 20 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * ink;
    }}
    uO_20={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 20, 2);
      const y = 0.05 + 0.9 * hash(s + 20, 4);
      const at = 0.5 * hash(s + 20, 5);
      const size = 0.7 + 0.6 * hash(s + 20, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 20 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * hole;
    }}
    uF_20={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 20, 2);
      const y = 0.05 + 0.9 * hash(s + 20, 4);
      const at = 0.5 * hash(s + 20, 5);
      const size = 0.7 + 0.6 * hash(s + 20, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 20 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * (ink >= reach / 1.08 ? 1 : 0);
    }}
    uX_21={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 21, 2);
      const y = 0.05 + 0.9 * hash(s + 21, 4);
      const at = 0.5 * hash(s + 21, 5);
      const size = 0.7 + 0.6 * hash(s + 21, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 21 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return x * 1920;
    }}
    uY_21={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 21, 2);
      const y = 0.05 + 0.9 * hash(s + 21, 4);
      const at = 0.5 * hash(s + 21, 5);
      const size = 0.7 + 0.6 * hash(s + 21, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 21 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return y * 1080;
    }}
    uI_21={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 21, 2);
      const y = 0.05 + 0.9 * hash(s + 21, 4);
      const at = 0.5 * hash(s + 21, 5);
      const size = 0.7 + 0.6 * hash(s + 21, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 21 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * ink;
    }}
    uO_21={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 21, 2);
      const y = 0.05 + 0.9 * hash(s + 21, 4);
      const at = 0.5 * hash(s + 21, 5);
      const size = 0.7 + 0.6 * hash(s + 21, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 21 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * hole;
    }}
    uF_21={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 21, 2);
      const y = 0.05 + 0.9 * hash(s + 21, 4);
      const at = 0.5 * hash(s + 21, 5);
      const size = 0.7 + 0.6 * hash(s + 21, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 21 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * (ink >= reach / 1.08 ? 1 : 0);
    }}
    uX_22={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 22, 2);
      const y = 0.05 + 0.9 * hash(s + 22, 4);
      const at = 0.5 * hash(s + 22, 5);
      const size = 0.7 + 0.6 * hash(s + 22, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 22 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return x * 1920;
    }}
    uY_22={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 22, 2);
      const y = 0.05 + 0.9 * hash(s + 22, 4);
      const at = 0.5 * hash(s + 22, 5);
      const size = 0.7 + 0.6 * hash(s + 22, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 22 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return y * 1080;
    }}
    uI_22={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 22, 2);
      const y = 0.05 + 0.9 * hash(s + 22, 4);
      const at = 0.5 * hash(s + 22, 5);
      const size = 0.7 + 0.6 * hash(s + 22, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 22 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * ink;
    }}
    uO_22={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 22, 2);
      const y = 0.05 + 0.9 * hash(s + 22, 4);
      const at = 0.5 * hash(s + 22, 5);
      const size = 0.7 + 0.6 * hash(s + 22, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 22 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * hole;
    }}
    uF_22={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 22, 2);
      const y = 0.05 + 0.9 * hash(s + 22, 4);
      const at = 0.5 * hash(s + 22, 5);
      const size = 0.7 + 0.6 * hash(s + 22, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 22 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * (ink >= reach / 1.08 ? 1 : 0);
    }}
    uX_23={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 23, 2);
      const y = 0.05 + 0.9 * hash(s + 23, 4);
      const at = 0.5 * hash(s + 23, 5);
      const size = 0.7 + 0.6 * hash(s + 23, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 23 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return x * 1920;
    }}
    uY_23={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 23, 2);
      const y = 0.05 + 0.9 * hash(s + 23, 4);
      const at = 0.5 * hash(s + 23, 5);
      const size = 0.7 + 0.6 * hash(s + 23, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 23 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return y * 1080;
    }}
    uI_23={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 23, 2);
      const y = 0.05 + 0.9 * hash(s + 23, 4);
      const at = 0.5 * hash(s + 23, 5);
      const size = 0.7 + 0.6 * hash(s + 23, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 23 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * ink;
    }}
    uO_23={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 23, 2);
      const y = 0.05 + 0.9 * hash(s + 23, 4);
      const at = 0.5 * hash(s + 23, 5);
      const size = 0.7 + 0.6 * hash(s + 23, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 23 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * hole;
    }}
    uF_23={(t) => {
      const s = round(seed);
      const x = 0.05 + 0.9 * hash(s + 23, 2);
      const y = 0.05 + 0.9 * hash(s + 23, 4);
      const at = 0.5 * hash(s + 23, 5);
      const size = 0.7 + 0.6 * hash(s + 23, 6);
      const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
      const L = duration > 0 ? duration : 1.2;
      const hd = clamp(hold, 0, L * 0.6);
      const half = (L - hd) / 2;
      const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
      const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
      const on = clamp(round(drops), 3, 24) > 23 ? 1 : 0;
      const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
      const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
      return on * (ink >= reach / 1.08 ? 1 : 0);
    }}
    frag={`
precision highp float;
uniform vec2 uRes;
uniform vec3 uCol;
uniform vec4 uX[24];
uniform vec4 uY[24];
uniform vec4 uI[24];
uniform vec4 uO[24];
uniform vec4 uF[24];
float smin(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}
void main() {
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) * (1080.0 / uRes.y);
  float a = 1e5;
  float b = 1e5;
  float full = 0.0;
  for (int i = 0; i < 24; i++) {
    full = max(full, uF[i].x);
    vec2 c = vec2(uX[i].x, uY[i].x);
    if (uI[i].x > 0.0) a = smin(a, length(p - c) - uI[i].x, 96.0);
    if (uO[i].x > 0.0) b = smin(b, length(p - c) - uO[i].x, 96.0);
  }
  if (full > 0.5) a = -1e5;
  float px = 1080.0 / uRes.y;
  float ink = clamp(0.5 - a / px, 0.0, 1.0) * clamp(0.5 + b / px, 0.0, 1.0);
  gl_FragColor = vec4(uCol * ink, ink);
}
`}
  />
);
