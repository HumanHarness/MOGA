// <tile-dissolve> (examples/transitions/components/tile-dissolve): the frame fills with tiles that pop up in a ripple
// from a point, rounded while they grow and square once they meet, so the frame ends one solid colour; the cut happens
// under them, and they shrink away in the same ripple, uncovering the new shot. `order: random` scatters them instead,
// like a dissolve. Place it over the whole frame, on top, centred on the cut (about 1.2 s, the cut at its middle).
//
// The tiles are a <Repeat> grid of about `size` px, a whole number across and down; each copy finds its column and row
// from its index and its start from its distance to (`fromX`, `fromY`: the stage's `x`, `y`, renamed in engine/convert-core.ts) (or seeded, for `random`), as the stage's tileDelays.
// The stage's colour, the main colour mixed 55% → 100% with the second as a tile grows, is the second colour under the
// main one at that opacity (the format has no color-mix). The solid backing shows while every tile is full; here that
// is the whole of the held cover, since the last tile is full exactly when the cover phase ends. `progress` below 0
// runs on the element's clock; keyed 0 → 1 it covers and 1 → 2 it uncovers.
// prettier-ignore
export const meta = {"preview":{"duration":2.4}};

export const params = {
  size: { type: 'number', default: 120, min: 40, max: 360, group: 'Look' },
  fromX: { type: 'number', default: 0.5, min: 0, max: 1, group: 'Look' },
  fromY: { type: 'number', default: 0.5, min: 0, max: 1, group: 'Look' },
  order: { type: 'string', default: 'ripple', group: 'Look' },
  palette: { type: 'string', default: 'primary', group: 'Look' },
  hold: { type: 'number', default: 0.06, min: 0, max: 0.5, group: 'Timing' },
  progress: { type: 'number', default: -1, min: -1, max: 2, group: 'Timing' },
};

export default () => (
  <Group id="frame">
    <Rect
      id="back"
      fill={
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
      h={1080}
      opacity={(t) => {
        const L = duration > 0 ? duration : 1.2;
        const hd = clamp(hold, 0, L * 0.6);
        const half = (L - hd) / 2;
        const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
        const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
        return cover >= 1 && reveal <= 0 ? 1 : 0;
      }}
      w={1920}
    />
    <Repeat
      id="tiles"
      columns={max(2, round(1920 / clamp(size, 40, 360)))}
      count={max(2, round(1920 / clamp(size, 40, 360))) * max(2, round(1080 / clamp(size, 40, 360)))}
      gap={1920 / max(2, round(1920 / clamp(size, 40, 360)))}
      gapY={1080 / max(2, round(1080 / clamp(size, 40, 360)))}
    >
      <Layer
        id="tile"
        scale={(t, i) => {
          const px = clamp(size, 40, 360);
          const cols = max(2, round(1920 / px));
          const rows = max(2, round(1080 / px));
          const L = duration > 0 ? duration : 1.2;
          const hd = clamp(hold, 0, L * 0.6);
          const half = (L - hd) / 2;
          const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
          const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
          const c = i - floor(i / cols) * cols;
          const r = floor(i / cols);
          const cx = clamp(fromX, 0, 1) * (cols - 1);
          const cy = clamp(fromY, 0, 1) * (rows - 1);
          const far = max(max(hypot(cx, cy), hypot(cols - 1 - cx, cy)), max(hypot(cx, rows - 1 - cy), hypot(cols - 1 - cx, rows - 1 - cy)));
          const d = (order === 'random' ? hash(c, r * 131 + cols) : far > 0 ? hypot(c - cx, r - cy) / far : 0) * 0.55;
          const s = reveal > 0 ? 1 - ease('inOutQuart', clamp((reveal - d) / 0.45, 0, 1), 1) : ease('inOutQuart', clamp((cover - d) / 0.45, 0, 1), 1);
          return s * mix(1, 1.08, s);
        }}
      >
        <Rect
          id="second"
          fill={
            palette === 'tertiary'
              ? '{md.sys.color.tertiary-container}'
              : palette === 'secondary'
                ? '{md.sys.color.secondary-container}'
                : palette === 'inverse'
                  ? '{md.sys.color.primary}'
                  : palette === 'surface'
                    ? '{md.sys.color.surface-container}'
                    : '{md.sys.color.primary-container}'
          }
          h={1080 / max(2, round(1080 / clamp(size, 40, 360)))}
          radius={(t, i) => {
            const px = clamp(size, 40, 360);
            const cols = max(2, round(1920 / px));
            const rows = max(2, round(1080 / px));
            const L = duration > 0 ? duration : 1.2;
            const hd = clamp(hold, 0, L * 0.6);
            const half = (L - hd) / 2;
            const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
            const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
            const c = i - floor(i / cols) * cols;
            const r = floor(i / cols);
            const cx = clamp(fromX, 0, 1) * (cols - 1);
            const cy = clamp(fromY, 0, 1) * (rows - 1);
            const far = max(max(hypot(cx, cy), hypot(cols - 1 - cx, cy)), max(hypot(cx, rows - 1 - cy), hypot(cols - 1 - cx, rows - 1 - cy)));
            const d = (order === 'random' ? hash(c, r * 131 + cols) : far > 0 ? hypot(c - cx, r - cy) / far : 0) * 0.55;
            const s = reveal > 0 ? 1 - ease('inOutQuart', clamp((reveal - d) / 0.45, 0, 1), 1) : ease('inOutQuart', clamp((cover - d) / 0.45, 0, 1), 1);
            return mix(0.5, 0, s * s) * min(1920 / cols, 1080 / rows);
          }}
          w={1920 / max(2, round(1920 / clamp(size, 40, 360)))}
        />
        <Rect
          id="main"
          fill={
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
          h={1080 / max(2, round(1080 / clamp(size, 40, 360)))}
          opacity={(t, i) => {
            const px = clamp(size, 40, 360);
            const cols = max(2, round(1920 / px));
            const rows = max(2, round(1080 / px));
            const L = duration > 0 ? duration : 1.2;
            const hd = clamp(hold, 0, L * 0.6);
            const half = (L - hd) / 2;
            const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
            const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
            const c = i - floor(i / cols) * cols;
            const r = floor(i / cols);
            const cx = clamp(fromX, 0, 1) * (cols - 1);
            const cy = clamp(fromY, 0, 1) * (rows - 1);
            const far = max(max(hypot(cx, cy), hypot(cols - 1 - cx, cy)), max(hypot(cx, rows - 1 - cy), hypot(cols - 1 - cx, rows - 1 - cy)));
            const d = (order === 'random' ? hash(c, r * 131 + cols) : far > 0 ? hypot(c - cx, r - cy) / far : 0) * 0.55;
            const s = reveal > 0 ? 1 - ease('inOutQuart', clamp((reveal - d) / 0.45, 0, 1), 1) : ease('inOutQuart', clamp((cover - d) / 0.45, 0, 1), 1);
            return mix(0.55, 1, clamp(s / 0.8, 0, 1));
          }}
          radius={(t, i) => {
            const px = clamp(size, 40, 360);
            const cols = max(2, round(1920 / px));
            const rows = max(2, round(1080 / px));
            const L = duration > 0 ? duration : 1.2;
            const hd = clamp(hold, 0, L * 0.6);
            const half = (L - hd) / 2;
            const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
            const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
            const c = i - floor(i / cols) * cols;
            const r = floor(i / cols);
            const cx = clamp(fromX, 0, 1) * (cols - 1);
            const cy = clamp(fromY, 0, 1) * (rows - 1);
            const far = max(max(hypot(cx, cy), hypot(cols - 1 - cx, cy)), max(hypot(cx, rows - 1 - cy), hypot(cols - 1 - cx, rows - 1 - cy)));
            const d = (order === 'random' ? hash(c, r * 131 + cols) : far > 0 ? hypot(c - cx, r - cy) / far : 0) * 0.55;
            const s = reveal > 0 ? 1 - ease('inOutQuart', clamp((reveal - d) / 0.45, 0, 1), 1) : ease('inOutQuart', clamp((cover - d) / 0.45, 0, 1), 1);
            return mix(0.5, 0, s * s) * min(1920 / cols, 1080 / rows);
          }}
          w={1920 / max(2, round(1920 / clamp(size, 40, 360)))}
        />
        <Draw id="draw" in={[ref('second'), ref('main')]} />
        <Output id="out" in={ref('draw')} />
      </Layer>
    </Repeat>
  </Group>
);
