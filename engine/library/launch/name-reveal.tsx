// <name-reveal> (examples/launch/components/name-reveal): a product's name landing like an airport board: every letter
// spins through a reel of other letters and stops on its own, left to right, each a beat after the last; a rule draws
// under it and the tagline rises. The reels are the stage's (the same hash), the same every render. Holds with a slow
// push and leaves together. The name is 240 px at 1080p, smaller when it would pass 80 %% of the width (measured whole
// by an unseen copy, `measure`).
//
// A reel is two texts laid out alike, each unit inside its own line's box (unitMask): one shows the glyph the reel is
// on and slides up out of the box, the other the next glyph sliding in under it; at rest the first shows the letter.
// A reel spins capitals and digits (the stage spins small letters for a small letter). Spaces are not units here, so
// a letter's place (which its beat and reel read) is its unit's spread across the whole name: exact at both ends.
// prettier-ignore
export const meta = {"preview":{"duration":3.5}};
export const params = {
  name: { type: 'string', default: 'LUMEN', group: 'Text', translate: true },
  tagline: { type: 'string', default: 'Light for every screen', group: 'Text', translate: true },
  spin: { type: 'number', default: 8, min: 2, max: 30, group: 'Look' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  focus: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
};

export default () => (
  <Group
    id="stage"
    scale={(t) => {
      const px = 240 * min(1, 1536 / max(1, size('measure').w));
      const N = len(name);
      const n = max(2, floor(spin + 0.5));
      const each = min(0.09, 0.9 / max(1, N - 1));
      const last = delay + (N - 1) * each + 0.7 + n * 0.03;
      const landed = last + 0.7;
      const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
      const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
      const drift = clamp((t - landed) / max(1, out - landed + 1), 0, 1);
      return (1 + 0.02 * (0.5 - cos(PI * drift) / 2)) * (0.94 + 0.06 * clamp(focus, 0, 1)) * (1 - l * 0.05);
    }}
    opacity={(t) => {
      const px = 240 * min(1, 1536 / max(1, size('measure').w));
      const N = len(name);
      const n = max(2, floor(spin + 0.5));
      const each = min(0.09, 0.9 / max(1, N - 1));
      const last = delay + (N - 1) * each + 0.7 + n * 0.03;
      const landed = last + 0.7;
      const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
      const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
      return (0.3 + 0.7 * clamp(focus, 0, 1)) * (1 - l);
    }}
    blur={(t) => (1 - clamp(focus, 0, 1)) * 10}
  >
    <Text id="measure" text={name} font="flex" size={240} weight={800} letterSpacing={-0.02} opacity={0} />
    <Text id="tag-measure" text={tagline} font="flex" size={(t) => max(28, 240 * min(1, 1536 / max(1, size('measure').w)) * 0.26)} weight={500} opacity={0} />
    <Text
      id="reel"
      text={name}
      font="flex"
      size={(t) => 240 * min(1, 1536 / max(1, size('measure').w))}
      weight={800}
      letterSpacing={-0.02}
      lineHeight={1}
      hug
      y={(t) => {
        const px = 240 * min(1, 1536 / max(1, size('measure').w));
        const tp = max(28, px * 0.26);
        const tagH = empty(tagline) ? 0 : px * 0.1 + tp * 1.45;
        const H = px * 1.162 + tagH;
        return -H / 2 + px / 2;
      }}
      color="{md.sys.color.on-surface}"
      split="chars"
      unitMask
      glyphs="ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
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
    />
    <Text
      id="reel-next"
      text={name}
      font="flex"
      size={(t) => 240 * min(1, 1536 / max(1, size('measure').w))}
      weight={800}
      letterSpacing={-0.02}
      lineHeight={1}
      hug
      y={(t) => {
        const px = 240 * min(1, 1536 / max(1, size('measure').w));
        const tp = max(28, px * 0.26);
        const tagH = empty(tagline) ? 0 : px * 0.1 + tp * 1.45;
        const H = px * 1.162 + tagH;
        return -H / 2 + px / 2;
      }}
      color="{md.sys.color.on-surface}"
      split="chars"
      unitMask
      glyphs="ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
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
    />
    <Rect
      id="rule"
      y={(t) => {
        const px = 240 * min(1, 1536 / max(1, size('measure').w));
        const tp = max(28, px * 0.26);
        const tagH = empty(tagline) ? 0 : px * 0.1 + tp * 1.45;
        const H = px * 1.162 + tagH;
        return -H / 2 + px * 1.141;
      }}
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
      h={(t) => 240 * min(1, 1536 / max(1, size('measure').w)) * 0.042}
      radius={(t) => 240 * min(1, 1536 / max(1, size('measure').w)) * 0.021}
      fill="{md.sys.color.primary}"
    />
    <Group
      id="tag-mask"
      when={!empty(tagline)}
      x={(t) => -size('tag-measure').w / 2}
      y={(t) => {
        const px = 240 * min(1, 1536 / max(1, size('measure').w));
        const tp = max(28, px * 0.26);
        const tagH = empty(tagline) ? 0 : px * 0.1 + tp * 1.45;
        const H = px * 1.162 + tagH;
        return -H / 2 + px * 1.262;
      }}
      w={(t) => size('tag-measure').w}
      h={(t) => max(28, 240 * min(1, 1536 / max(1, size('measure').w)) * 0.26) * 1.45}
      clip
    >
      <Text
        id="tag"
        text={tagline}
        font="flex"
        size={(t) => max(28, 240 * min(1, 1536 / max(1, size('measure').w)) * 0.26)}
        weight={500}
        color="{md.sys.color.on-surface-variant}"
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
      />
    </Group>
  </Group>
);
