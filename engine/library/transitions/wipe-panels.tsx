// <wipe-panels> (examples/transitions/components/wipe-panels): bands of colour slice across the frame at a slant, one
// after another, until the frame is covered; the cut happens under them, and they carry on out of the far side, the
// top band first, so each colour peels away before the new shot shows. Place it over the whole frame, on top, centred
// on the cut (about 1.2 s, the cut at its middle).
//
// The stage turns a rig 2.2 frames wide (`inset: -60%`) by the direction and the slant and slides each band along it:
// here the bands are 2.2 × 1920 by 2.2 × 1080, turned by `rotate` on their group. `progress` below 0 runs on the
// element's clock (covered at its middle for `hold` seconds); keyed 0 → 1 it covers and 1 → 2 it uncovers. Motion blur
// is the engine's, a 180° shutter (the stage's default `shutter`; `motionBlur` takes a fixed number), smeared along how
// far each band moves in the frame, keyed or not. The palette picks M3 roles,
// strongest on the top band.
// prettier-ignore
export const meta = {"preview":{"duration":2.4}};
export const params = {
  panels: { type: 'number', default: 3, min: 1, max: 4, group: 'Look' },
  direction: { type: 'string', default: 'right', group: 'Look' },
  angle: { type: 'number', default: 12, min: -45, max: 45, group: 'Look' },
  palette: { type: 'string', default: 'primary', group: 'Look' },
  hold: { type: 'number', default: 0.06, min: 0, max: 0.5, group: 'Timing' },
  progress: { type: 'number', default: -1, min: -1, max: 2, group: 'Timing' },
};

export default () => (
  <Group id="frame" x={-960} y={-540} w={1920} h={1080} clip>
    <Group id="rig" x={960} y={540} rotate={(direction === 'left' ? 180 : direction === 'up' ? -90 : direction === 'down' ? 90 : 0) + angle}>
      <Rect
        id="band-0"
        when={round(clamp(panels, 1, 4)) > 0}
        w={4224}
        h={2376}
        fill={
          round(clamp(panels, 1, 4)) === 1
            ? palette === 'tertiary'
              ? '{md.sys.color.tertiary}'
              : palette === 'secondary'
                ? '{md.sys.color.secondary}'
                : palette === 'inverse'
                  ? '{md.sys.color.inverse-surface}'
                  : palette === 'surface'
                    ? '{md.sys.color.surface-container-highest}'
                    : '{md.sys.color.primary}'
            : round(clamp(panels, 1, 4)) === 2
              ? palette === 'tertiary'
                ? '{md.sys.color.tertiary-container}'
                : palette === 'secondary'
                  ? '{md.sys.color.secondary-container}'
                  : palette === 'inverse'
                    ? '{md.sys.color.primary}'
                    : palette === 'surface'
                      ? '{md.sys.color.surface-container}'
                      : '{md.sys.color.primary-container}'
              : round(clamp(panels, 1, 4)) === 3
                ? palette === 'tertiary'
                  ? '{md.sys.color.primary}'
                  : palette === 'secondary'
                    ? '{md.sys.color.primary-container}'
                    : palette === 'inverse'
                      ? '{md.sys.color.surface-container-highest}'
                      : palette === 'surface'
                        ? '{md.sys.color.primary-container}'
                        : '{md.sys.color.tertiary}'
                : palette === 'tertiary'
                  ? '{md.sys.color.tertiary}'
                  : palette === 'secondary'
                    ? '{md.sys.color.secondary}'
                    : palette === 'inverse'
                      ? '{md.sys.color.inverse-surface}'
                      : palette === 'surface'
                        ? '{md.sys.color.surface-container-highest}'
                        : '{md.sys.color.primary}'
        }
        motionBlur={180}
        opacity={(t) => {
          const n = clamp(round(panels), 1, 4);
          const L = duration > 0 ? duration : 1.2;
          const hd = clamp(hold, 0, L * 0.6);
          const half = (L - hd) / 2;
          const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
          const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
          const span = 1 - 0.16 * (n - 1);
          const k =
            reveal > 0
              ? ease('inOutQuart', clamp((reveal - (n - 1 - 0) * 0.16) / span, 0, 1), 1)
              : ease('inOutQuart', clamp((cover - 0 * 0.16) / span, 0, 1), 1) - 1;
          return k <= -1 || k >= 1 ? 0 : 1;
        }}
        x={(t) => {
          const n = clamp(round(panels), 1, 4);
          const L = duration > 0 ? duration : 1.2;
          const hd = clamp(hold, 0, L * 0.6);
          const half = (L - hd) / 2;
          const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
          const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
          const span = 1 - 0.16 * (n - 1);
          const k =
            reveal > 0
              ? ease('inOutQuart', clamp((reveal - (n - 1 - 0) * 0.16) / span, 0, 1), 1)
              : ease('inOutQuart', clamp((cover - 0 * 0.16) / span, 0, 1), 1) - 1;
          return k * 1.01 * 4224;
        }}
      />
      <Rect
        id="band-1"
        when={round(clamp(panels, 1, 4)) > 1}
        w={4224}
        h={2376}
        fill={
          round(clamp(panels, 1, 4)) === 2
            ? palette === 'tertiary'
              ? '{md.sys.color.tertiary}'
              : palette === 'secondary'
                ? '{md.sys.color.secondary}'
                : palette === 'inverse'
                  ? '{md.sys.color.inverse-surface}'
                  : palette === 'surface'
                    ? '{md.sys.color.surface-container-highest}'
                    : '{md.sys.color.primary}'
            : round(clamp(panels, 1, 4)) === 3
              ? palette === 'tertiary'
                ? '{md.sys.color.tertiary-container}'
                : palette === 'secondary'
                  ? '{md.sys.color.secondary-container}'
                  : palette === 'inverse'
                    ? '{md.sys.color.primary}'
                    : palette === 'surface'
                      ? '{md.sys.color.surface-container}'
                      : '{md.sys.color.primary-container}'
              : palette === 'tertiary'
                ? '{md.sys.color.primary}'
                : palette === 'secondary'
                  ? '{md.sys.color.primary-container}'
                  : palette === 'inverse'
                    ? '{md.sys.color.surface-container-highest}'
                    : palette === 'surface'
                      ? '{md.sys.color.primary-container}'
                      : '{md.sys.color.tertiary}'
        }
        motionBlur={180}
        opacity={(t) => {
          const n = clamp(round(panels), 1, 4);
          const L = duration > 0 ? duration : 1.2;
          const hd = clamp(hold, 0, L * 0.6);
          const half = (L - hd) / 2;
          const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
          const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
          const span = 1 - 0.16 * (n - 1);
          const k =
            reveal > 0
              ? ease('inOutQuart', clamp((reveal - (n - 1 - 1) * 0.16) / span, 0, 1), 1)
              : ease('inOutQuart', clamp((cover - 1 * 0.16) / span, 0, 1), 1) - 1;
          return k <= -1 || k >= 1 ? 0 : 1;
        }}
        x={(t) => {
          const n = clamp(round(panels), 1, 4);
          const L = duration > 0 ? duration : 1.2;
          const hd = clamp(hold, 0, L * 0.6);
          const half = (L - hd) / 2;
          const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
          const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
          const span = 1 - 0.16 * (n - 1);
          const k =
            reveal > 0
              ? ease('inOutQuart', clamp((reveal - (n - 1 - 1) * 0.16) / span, 0, 1), 1)
              : ease('inOutQuart', clamp((cover - 1 * 0.16) / span, 0, 1), 1) - 1;
          return k * 1.01 * 4224;
        }}
      />
      <Rect
        id="band-2"
        when={round(clamp(panels, 1, 4)) > 2}
        w={4224}
        h={2376}
        fill={
          round(clamp(panels, 1, 4)) === 3
            ? palette === 'tertiary'
              ? '{md.sys.color.tertiary}'
              : palette === 'secondary'
                ? '{md.sys.color.secondary}'
                : palette === 'inverse'
                  ? '{md.sys.color.inverse-surface}'
                  : palette === 'surface'
                    ? '{md.sys.color.surface-container-highest}'
                    : '{md.sys.color.primary}'
            : palette === 'tertiary'
              ? '{md.sys.color.tertiary-container}'
              : palette === 'secondary'
                ? '{md.sys.color.secondary-container}'
                : palette === 'inverse'
                  ? '{md.sys.color.primary}'
                  : palette === 'surface'
                    ? '{md.sys.color.surface-container}'
                    : '{md.sys.color.primary-container}'
        }
        motionBlur={180}
        opacity={(t) => {
          const n = clamp(round(panels), 1, 4);
          const L = duration > 0 ? duration : 1.2;
          const hd = clamp(hold, 0, L * 0.6);
          const half = (L - hd) / 2;
          const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
          const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
          const span = 1 - 0.16 * (n - 1);
          const k =
            reveal > 0
              ? ease('inOutQuart', clamp((reveal - (n - 1 - 2) * 0.16) / span, 0, 1), 1)
              : ease('inOutQuart', clamp((cover - 2 * 0.16) / span, 0, 1), 1) - 1;
          return k <= -1 || k >= 1 ? 0 : 1;
        }}
        x={(t) => {
          const n = clamp(round(panels), 1, 4);
          const L = duration > 0 ? duration : 1.2;
          const hd = clamp(hold, 0, L * 0.6);
          const half = (L - hd) / 2;
          const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
          const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
          const span = 1 - 0.16 * (n - 1);
          const k =
            reveal > 0
              ? ease('inOutQuart', clamp((reveal - (n - 1 - 2) * 0.16) / span, 0, 1), 1)
              : ease('inOutQuart', clamp((cover - 2 * 0.16) / span, 0, 1), 1) - 1;
          return k * 1.01 * 4224;
        }}
      />
      <Rect
        id="band-3"
        when={round(clamp(panels, 1, 4)) > 3}
        w={4224}
        h={2376}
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
        motionBlur={180}
        opacity={(t) => {
          const n = clamp(round(panels), 1, 4);
          const L = duration > 0 ? duration : 1.2;
          const hd = clamp(hold, 0, L * 0.6);
          const half = (L - hd) / 2;
          const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
          const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
          const span = 1 - 0.16 * (n - 1);
          const k =
            reveal > 0
              ? ease('inOutQuart', clamp((reveal - (n - 1 - 3) * 0.16) / span, 0, 1), 1)
              : ease('inOutQuart', clamp((cover - 3 * 0.16) / span, 0, 1), 1) - 1;
          return k <= -1 || k >= 1 ? 0 : 1;
        }}
        x={(t) => {
          const n = clamp(round(panels), 1, 4);
          const L = duration > 0 ? duration : 1.2;
          const hd = clamp(hold, 0, L * 0.6);
          const half = (L - hd) / 2;
          const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
          const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
          const span = 1 - 0.16 * (n - 1);
          const k =
            reveal > 0
              ? ease('inOutQuart', clamp((reveal - (n - 1 - 3) * 0.16) / span, 0, 1), 1)
              : ease('inOutQuart', clamp((cover - 3 * 0.16) / span, 0, 1), 1) - 1;
          return k * 1.01 * 4224;
        }}
      />
    </Group>
  </Group>
);
