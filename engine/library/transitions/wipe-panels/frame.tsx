export const params = {
  panels: { type: 'number', default: 3, min: 1, max: 4, group: 'Look' },
  direction: { type: 'string', default: 'right', group: 'Look' },
  angle: { type: 'number', default: 12, min: -45, max: 45, group: 'Look' },
  palette: { type: 'string', default: 'primary', group: 'Look' },
  hold: { type: 'number', default: 0.06, min: 0, max: 0.5, group: 'Timing' },
  progress: { type: 'number', default: -1, min: -1, max: 2, group: 'Timing' },
};

export default () => (
  <Group id="root">
    <Layer id="rig" rotate={(direction === 'left' ? 180 : direction === 'up' ? -90 : direction === 'down' ? 90 : 0) + angle} x={960} y={540}>
      <Rect
        id="band-0"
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
        h={2376}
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
        w={4224}
        when={round(clamp(panels, 1, 4)) > 0}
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
        h={2376}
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
        w={4224}
        when={round(clamp(panels, 1, 4)) > 1}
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
        h={2376}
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
        w={4224}
        when={round(clamp(panels, 1, 4)) > 2}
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
        h={2376}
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
        w={4224}
        when={round(clamp(panels, 1, 4)) > 3}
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
      <Draw id="draw" in={[ref('band-0'), ref('band-1'), ref('band-2'), ref('band-3')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
  </Group>
);
