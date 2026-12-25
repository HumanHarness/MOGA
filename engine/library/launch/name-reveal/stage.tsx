export const params = {
  name: { type: 'string', default: 'LUMEN', group: 'Text', translate: true },
  tagline: { type: 'string', default: 'Light for every screen', group: 'Text', translate: true },
  spin: { type: 'number', default: 8, min: 2, max: 30, group: 'Look' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
};

export default () => (
  <Group id="root">
    <Text id="measure" font="flex" letterSpacing={-0.02} opacity={0} size={240} text={name} weight={800} />
    <Text id="tag-measure" font="flex" opacity={0} size={(t) => max(28, 240 * min(1, 1536 / max(1, size('measure').w)) * 0.26)} text={tagline} weight={500} />
    <Text
      id="reel"
      color="{md.sys.color.on-surface}"
      font="flex"
      glyphs="ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
      hug={true}
      letterSpacing={-0.02}
      lineHeight={1}
      size={(t) => 240 * min(1, 1536 / max(1, size('measure').w))}
      split="chars"
      text={name}
      unitBlur={(t, u, units) => {
        const px = 240 * min(1, 1536 / max(1, size('measure').w));
        const N = len(name);
        const n = max(2, floor(spin + 0.5));
        const each = min(0.09, 0.9 / max(1, N - 1));
        const last = delay + (N - 1) * each + 0.7 + n * 0.03;
        const landed = last + 0.7;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        const U = cjk(name) ? N : N - max(0, words(name) - 1);
        const place = U > 1 ? floor((u * (N - 1)) / (U - 1) + 0.5) : 0;
        const at = delay + place * each;
        const k = clamp(ease('outExpo', t - at, 0.7 + n * 0.03), 0, 1);
        const j = floor(k * n);
        const frac = k * n - j;
        return k > 0 && k < 0.85 ? (1 - k) * 0.03 * px : 0;
      }}
      unitGlyph={(t, u, units) => {
        const px = 240 * min(1, 1536 / max(1, size('measure').w));
        const N = len(name);
        const n = max(2, floor(spin + 0.5));
        const each = min(0.09, 0.9 / max(1, N - 1));
        const last = delay + (N - 1) * each + 0.7 + n * 0.03;
        const landed = last + 0.7;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        const U = cjk(name) ? N : N - max(0, words(name) - 1);
        const place = U > 1 ? floor((u * (N - 1)) / (U - 1) + 0.5) : 0;
        const at = delay + place * each;
        const k = clamp(ease('outExpo', t - at, 0.7 + n * 0.03), 0, 1);
        const j = floor(k * n);
        const frac = k * n - j;
        return t < at ? -2 : j >= n ? -1 : floor(hash(place + 1, j + 7) * 36);
      }}
      unitMask={true}
      unitY={(t, u, units) => {
        const px = 240 * min(1, 1536 / max(1, size('measure').w));
        const N = len(name);
        const n = max(2, floor(spin + 0.5));
        const each = min(0.09, 0.9 / max(1, N - 1));
        const last = delay + (N - 1) * each + 0.7 + n * 0.03;
        const landed = last + 0.7;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        const U = cjk(name) ? N : N - max(0, words(name) - 1);
        const place = U > 1 ? floor((u * (N - 1)) / (U - 1) + 0.5) : 0;
        const at = delay + place * each;
        const k = clamp(ease('outExpo', t - at, 0.7 + n * 0.03), 0, 1);
        const j = floor(k * n);
        const frac = k * n - j;
        return k >= 1 ? 0 : -frac * px;
      }}
      weight={800}
      y={(t) => {
        const px = 240 * min(1, 1536 / max(1, size('measure').w));
        const tp = max(28, px * 0.26);
        const tagH = empty(tagline) ? 0 : px * 0.1 + tp * 1.45;
        const H = px * 1.162 + tagH;
        return -H / 2 + px / 2;
      }}
    />
    <Text
      id="reel-next"
      color="{md.sys.color.on-surface}"
      font="flex"
      glyphs="ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
      hug={true}
      letterSpacing={-0.02}
      lineHeight={1}
      size={(t) => 240 * min(1, 1536 / max(1, size('measure').w))}
      split="chars"
      text={name}
      unitBlur={(t, u, units) => {
        const px = 240 * min(1, 1536 / max(1, size('measure').w));
        const N = len(name);
        const n = max(2, floor(spin + 0.5));
        const each = min(0.09, 0.9 / max(1, N - 1));
        const last = delay + (N - 1) * each + 0.7 + n * 0.03;
        const landed = last + 0.7;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        const U = cjk(name) ? N : N - max(0, words(name) - 1);
        const place = U > 1 ? floor((u * (N - 1)) / (U - 1) + 0.5) : 0;
        const at = delay + place * each;
        const k = clamp(ease('outExpo', t - at, 0.7 + n * 0.03), 0, 1);
        const j = floor(k * n);
        const frac = k * n - j;
        return k > 0 && k < 0.85 ? (1 - k) * 0.03 * px : 0;
      }}
      unitGlyph={(t, u, units) => {
        const px = 240 * min(1, 1536 / max(1, size('measure').w));
        const N = len(name);
        const n = max(2, floor(spin + 0.5));
        const each = min(0.09, 0.9 / max(1, N - 1));
        const last = delay + (N - 1) * each + 0.7 + n * 0.03;
        const landed = last + 0.7;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        const U = cjk(name) ? N : N - max(0, words(name) - 1);
        const place = U > 1 ? floor((u * (N - 1)) / (U - 1) + 0.5) : 0;
        const at = delay + place * each;
        const k = clamp(ease('outExpo', t - at, 0.7 + n * 0.03), 0, 1);
        const j = floor(k * n);
        const frac = k * n - j;
        return t < at || k >= 1 ? -2 : j + 1 >= n ? -1 : floor(hash(place + 1, j + 8) * 36);
      }}
      unitMask={true}
      unitY={(t, u, units) => {
        const px = 240 * min(1, 1536 / max(1, size('measure').w));
        const N = len(name);
        const n = max(2, floor(spin + 0.5));
        const each = min(0.09, 0.9 / max(1, N - 1));
        const last = delay + (N - 1) * each + 0.7 + n * 0.03;
        const landed = last + 0.7;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        const U = cjk(name) ? N : N - max(0, words(name) - 1);
        const place = U > 1 ? floor((u * (N - 1)) / (U - 1) + 0.5) : 0;
        const at = delay + place * each;
        const k = clamp(ease('outExpo', t - at, 0.7 + n * 0.03), 0, 1);
        const j = floor(k * n);
        const frac = k * n - j;
        return (1 - frac) * px;
      }}
      weight={800}
      y={(t) => {
        const px = 240 * min(1, 1536 / max(1, size('measure').w));
        const tp = max(28, px * 0.26);
        const tagH = empty(tagline) ? 0 : px * 0.1 + tp * 1.45;
        const H = px * 1.162 + tagH;
        return -H / 2 + px / 2;
      }}
    />
    <Rect
      id="rule"
      fill="{md.sys.color.primary}"
      h={(t) => 240 * min(1, 1536 / max(1, size('measure').w)) * 0.042}
      radius={(t) => 240 * min(1, 1536 / max(1, size('measure').w)) * 0.021}
      w={(t) => {
        const px = 240 * min(1, 1536 / max(1, size('measure').w));
        const N = len(name);
        const n = max(2, floor(spin + 0.5));
        const each = min(0.09, 0.9 / max(1, N - 1));
        const last = delay + (N - 1) * each + 0.7 + n * 0.03;
        const landed = last + 0.7;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        const r = clamp(ease('inOut(2)', t - last + 0.3, 0.7), 0, 1);
        return max((size('measure').w * px) / 240, size('tag-measure').w) * r;
      }}
      y={(t) => {
        const px = 240 * min(1, 1536 / max(1, size('measure').w));
        const tp = max(28, px * 0.26);
        const tagH = empty(tagline) ? 0 : px * 0.1 + tp * 1.45;
        const H = px * 1.162 + tagH;
        return -H / 2 + px * 1.141;
      }}
    />
    <Layer
      id="tag-mask"
      clip={true}
      h={(t) => max(28, 240 * min(1, 1536 / max(1, size('measure').w)) * 0.26) * 1.45}
      w={(t) => size('tag-measure').w}
      when={!empty(tagline)}
      x={(t) => -size('tag-measure').w / 2}
      y={(t) => {
        const px = 240 * min(1, 1536 / max(1, size('measure').w));
        const tp = max(28, px * 0.26);
        const tagH = empty(tagline) ? 0 : px * 0.1 + tp * 1.45;
        const H = px * 1.162 + tagH;
        return -H / 2 + px * 1.262;
      }}
    >
      <Text
        id="tag"
        color="{md.sys.color.on-surface-variant}"
        font="flex"
        opacity={(t) => {
          const px = 240 * min(1, 1536 / max(1, size('measure').w));
          const N = len(name);
          const n = max(2, floor(spin + 0.5));
          const each = min(0.09, 0.9 / max(1, N - 1));
          const last = delay + (N - 1) * each + 0.7 + n * 0.03;
          const landed = last + 0.7;
          const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
          const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
          return clamp(ease('out(2)', t - last, 0.4), 0, 1);
        }}
        size={(t) => max(28, 240 * min(1, 1536 / max(1, size('measure').w)) * 0.26)}
        text={tagline}
        weight={500}
        x={(t) => size('tag-measure').w / 2}
        y={(t) => {
          const px = 240 * min(1, 1536 / max(1, size('measure').w));
          const N = len(name);
          const n = max(2, floor(spin + 0.5));
          const each = min(0.09, 0.9 / max(1, N - 1));
          const last = delay + (N - 1) * each + 0.7 + n * 0.03;
          const landed = last + 0.7;
          const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
          const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
          const tp = max(28, px * 0.26);
          const a = clamp(ease('out(3)', t - last, 0.7), 0, 1);
          return tp * 0.04 + tp * 0.635 + (1 - a) * 1.1 * tp * 1.27;
        }}
      />
      <Draw id="draw" in={[ref('tag')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
  </Group>
);
