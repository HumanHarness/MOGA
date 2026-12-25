// <spot-light> (examples/product-ui/components/spot-light): dims everything but one place. The hole closes in from the
// whole frame onto its target like an iris, then follows its target when it is keyed, so it can hop from one thing to
// the next; a thin ring can outline it. Put it over the whole frame: it fills a `width` × `height` box centred where it
// is placed, and its target is in that box's pixels from its top-left corner, as the stage's is.
//
// The stage names the target `x`, `y`, `w`, `h`, which an instance takes for its own place: here they are
// `spotX`, `spotY`, `spotW`, `spotH` (`renamed` in engine/convert.ts). The dim fades up over 0.3 s and, with the ring,
// fades out over the element's last 0.4 s. The scrim is black, so the stage's dim (blended in sRGB) darkens what is
// under it by 1 − dim, which in linear light is an opacity of 1 − (1 − dim)^2.2.
// prettier-ignore
export const meta = {"preview":{"duration":2.8}};

export const params = {
  spotX: { type: 'number', default: 960, group: 'Target' },
  spotY: { type: 'number', default: 540, group: 'Target' },
  spotW: { type: 'number', default: 480, min: 1, group: 'Target' },
  spotH: { type: 'number', default: 300, min: 1, group: 'Target' },
  shape: { type: 'string', default: 'rect', group: 'Look' },
  radius: { type: 'number', default: 20, min: 0, group: 'Look' },
  dim: { type: 'number', default: 0.55, min: 0, max: 1, group: 'Look' },
  ring: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  iris: { type: 'number', default: 0.9, min: 0, max: 3, group: 'Timing' },
  width: { type: 'number', default: 1920, min: 1, group: 'Box' },
  height: { type: 'number', default: 1080, min: 1, group: 'Box' },
};

export default () => (
  <Layer id="spot" clip={true} h={height} w={width} x={-width / 2} y={-height / 2}>
    <Subtract
      id="scrim"
      fill="{md.sys.color.scrim}"
      opacity={(t) => {
        const out = duration > 0 ? clamp(ease('inOutCubic', t - (duration - 0.4), 0.4), 0, 1) : 0;
        return 1 - pow(1 - clamp(dim, 0, 1) * min(clamp(t / 0.3, 0, 1), 1 - out), 2.2);
      }}
    >
      <Rect id="frame" h={height} w={width} x={width / 2} y={height / 2} />
      <Rect
        id="hole"
        h={(t) => {
          const circle = shape === 'circle';
          const w0 = circle ? max(max(1, spotW), max(1, spotH)) : max(1, spotW);
          const h0 = circle ? w0 : max(1, spotH);
          const k = iris > 0 ? clamp(ease('inOutCubic', t / clamp(iris, 0, 3), 1), 0, 1) : 1;
          const big = 2.2 * sqrt(width * width + height * height);
          const ww = big + (w0 - big) * k;
          const hh = big * (circle ? 1 : height / width) + (h0 - big * (circle ? 1 : height / width)) * k;
          const sw = max(1.5, height / 540);
          return hh;
        }}
        radius={(t) => {
          const circle = shape === 'circle';
          const w0 = circle ? max(max(1, spotW), max(1, spotH)) : max(1, spotW);
          const h0 = circle ? w0 : max(1, spotH);
          const k = iris > 0 ? clamp(ease('inOutCubic', t / clamp(iris, 0, 3), 1), 0, 1) : 1;
          const big = 2.2 * sqrt(width * width + height * height);
          const ww = big + (w0 - big) * k;
          const hh = big * (circle ? 1 : height / width) + (h0 - big * (circle ? 1 : height / width)) * k;
          const sw = max(1.5, height / 540);
          return circle ? ww / 2 : max(0, radius);
        }}
        w={(t) => {
          const circle = shape === 'circle';
          const w0 = circle ? max(max(1, spotW), max(1, spotH)) : max(1, spotW);
          const h0 = circle ? w0 : max(1, spotH);
          const k = iris > 0 ? clamp(ease('inOutCubic', t / clamp(iris, 0, 3), 1), 0, 1) : 1;
          const big = 2.2 * sqrt(width * width + height * height);
          const ww = big + (w0 - big) * k;
          const hh = big * (circle ? 1 : height / width) + (h0 - big * (circle ? 1 : height / width)) * k;
          const sw = max(1.5, height / 540);
          return ww;
        }}
        x={(t) => spotX}
        y={(t) => spotY}
      />
    </Subtract>
    {/* the ring, inside the hole's edge */}
    <Rect
      id="ring"
      h={(t) => {
        const circle = shape === 'circle';
        const w0 = circle ? max(max(1, spotW), max(1, spotH)) : max(1, spotW);
        const h0 = circle ? w0 : max(1, spotH);
        const k = iris > 0 ? clamp(ease('inOutCubic', t / clamp(iris, 0, 3), 1), 0, 1) : 1;
        const big = 2.2 * sqrt(width * width + height * height);
        const ww = big + (w0 - big) * k;
        const hh = big * (circle ? 1 : height / width) + (h0 - big * (circle ? 1 : height / width)) * k;
        const sw = max(1.5, height / 540);
        return max(0, hh - sw);
      }}
      opacity={(t) => {
        const circle = shape === 'circle';
        const w0 = circle ? max(max(1, spotW), max(1, spotH)) : max(1, spotW);
        const h0 = circle ? w0 : max(1, spotH);
        const k = iris > 0 ? clamp(ease('inOutCubic', t / clamp(iris, 0, 3), 1), 0, 1) : 1;
        const big = 2.2 * sqrt(width * width + height * height);
        const ww = big + (w0 - big) * k;
        const hh = big * (circle ? 1 : height / width) + (h0 - big * (circle ? 1 : height / width)) * k;
        const sw = max(1.5, height / 540);
        const out = duration > 0 ? clamp(ease('inOutCubic', t - (duration - 0.4), 0.4), 0, 1) : 0;
        return k * (1 - out);
      }}
      radius={(t) => {
        const circle = shape === 'circle';
        const w0 = circle ? max(max(1, spotW), max(1, spotH)) : max(1, spotW);
        const h0 = circle ? w0 : max(1, spotH);
        const k = iris > 0 ? clamp(ease('inOutCubic', t / clamp(iris, 0, 3), 1), 0, 1) : 1;
        const big = 2.2 * sqrt(width * width + height * height);
        const ww = big + (w0 - big) * k;
        const hh = big * (circle ? 1 : height / width) + (h0 - big * (circle ? 1 : height / width)) * k;
        const sw = max(1.5, height / 540);
        return circle ? (ww - sw) / 2 : max(0, max(0, radius) - sw / 2);
      }}
      stroke="{md.sys.color.primary}"
      strokeWidth={max(1.5, height / 540)}
      w={(t) => {
        const circle = shape === 'circle';
        const w0 = circle ? max(max(1, spotW), max(1, spotH)) : max(1, spotW);
        const h0 = circle ? w0 : max(1, spotH);
        const k = iris > 0 ? clamp(ease('inOutCubic', t / clamp(iris, 0, 3), 1), 0, 1) : 1;
        const big = 2.2 * sqrt(width * width + height * height);
        const ww = big + (w0 - big) * k;
        const hh = big * (circle ? 1 : height / width) + (h0 - big * (circle ? 1 : height / width)) * k;
        const sw = max(1.5, height / 540);
        return max(0, ww - sw);
      }}
      when={ring > 0}
      x={(t) => spotX}
      y={(t) => spotY}
    />
    <Draw id="draw" in={[ref('scrim'), ref('ring')]} />
    <Output id="out" in={ref('draw')} />
  </Layer>
);
