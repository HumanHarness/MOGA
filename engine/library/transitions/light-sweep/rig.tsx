export const params = {
  width: { type: 'number', default: 0.35, min: 0.05, max: 1, group: 'Look' },
  hold: { type: 'number', default: 0.04, min: 0, max: 0.5, group: 'Timing' },
  progress: { type: 'number', default: -1, min: -1, max: 2, group: 'Timing' },
};

export default () => (
  <Group id="root">
    <Grade
      id="burn"
      blur={(t) => {
        const L = duration > 0 ? duration : 1.2;
        const hd = clamp(hold, 0, L * 0.6);
        const half = (L - hd) / 2;
        const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
        const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
        const swell = reveal > 0 ? 1 - reveal : cover;
        const k = swell * swell;
        return k * 6;
      }}
      exposure={(t) => {
        const L = duration > 0 ? duration : 1.2;
        const hd = clamp(hold, 0, L * 0.6);
        const half = (L - hd) / 2;
        const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
        const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
        const swell = reveal > 0 ? 1 - reveal : cover;
        const k = swell * swell;
        return k > 0.01 ? 0.14 + 0.71 * k : 0;
      }}
      opacity={(t) => {
        const L = duration > 0 ? duration : 1.2;
        const hd = clamp(hold, 0, L * 0.6);
        const half = (L - hd) / 2;
        const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
        const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
        const swell = reveal > 0 ? 1 - reveal : cover;
        return clamp(min(cover * 4, (1 - reveal) * 4), 0, 1);
      }}
      saturation={(t) => {
        const L = duration > 0 ? duration : 1.2;
        const hd = clamp(hold, 0, L * 0.6);
        const half = (L - hd) / 2;
        const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
        const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
        const swell = reveal > 0 ? 1 - reveal : cover;
        const k = swell * swell;
        return 1.1 - 0.4 * k;
      }}
    >
      <Rect
        id="under"
        fill="#000"
        h={2160}
        w={(t) => {
          const L = duration > 0 ? duration : 1.2;
          const hd = clamp(hold, 0, L * 0.6);
          const half = (L - hd) / 2;
          const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
          const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
          const swell = reveal > 0 ? 1 - reveal : cover;
          return 1920 * clamp(width, 0.05, 1) * (0.5 + 1.1 * swell * swell);
        }}
        x={(t) => {
          const L = duration > 0 ? duration : 1.2;
          const hd = clamp(hold, 0, L * 0.6);
          const half = (L - hd) / 2;
          const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
          const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
          const swell = reveal > 0 ? 1 - reveal : cover;
          return (ease('inOutCubic', reveal > 0 ? 0.5 + 0.5 * reveal : 0.5 * cover, 1) - 0.5) * 1920 * 2.2;
        }}
      />
    </Grade>
    <Rect
      id="tint"
      fill="linear-gradient(90deg, transparent, {md.sys.color.primary} 30%, {md.sys.color.primary} 70%, transparent)"
      h={2160}
      motionBlur={180}
      opacity={(t) => {
        const L = duration > 0 ? duration : 1.2;
        const hd = clamp(hold, 0, L * 0.6);
        const half = (L - hd) / 2;
        const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
        const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
        const swell = reveal > 0 ? 1 - reveal : cover;
        const k = swell * swell;
        return 0.22 * clamp(min(cover * 4, (1 - reveal) * 4), 0, 1);
      }}
      w={(t) => {
        const L = duration > 0 ? duration : 1.2;
        const hd = clamp(hold, 0, L * 0.6);
        const half = (L - hd) / 2;
        const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
        const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
        const swell = reveal > 0 ? 1 - reveal : cover;
        return 1920 * clamp(width, 0.05, 1) * (0.5 + 1.1 * swell * swell);
      }}
      x={(t) => {
        const L = duration > 0 ? duration : 1.2;
        const hd = clamp(hold, 0, L * 0.6);
        const half = (L - hd) / 2;
        const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
        const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
        const swell = reveal > 0 ? 1 - reveal : cover;
        return (ease('inOutCubic', reveal > 0 ? 0.5 + 0.5 * reveal : 0.5 * cover, 1) - 0.5) * 1920 * 2.2;
      }}
    />
    <Rect
      id="core"
      fill="linear-gradient(90deg, transparent 30%, {md.sys.color.surface-bright} 50%, transparent 70%)"
      h={2160}
      motionBlur={180}
      opacity={(t) => {
        const L = duration > 0 ? duration : 1.2;
        const hd = clamp(hold, 0, L * 0.6);
        const half = (L - hd) / 2;
        const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
        const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
        const swell = reveal > 0 ? 1 - reveal : cover;
        const k = swell * swell;
        return 0.92 * clamp(min(cover * 4, (1 - reveal) * 4), 0, 1);
      }}
      w={(t) => {
        const L = duration > 0 ? duration : 1.2;
        const hd = clamp(hold, 0, L * 0.6);
        const half = (L - hd) / 2;
        const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
        const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
        const swell = reveal > 0 ? 1 - reveal : cover;
        return 1920 * clamp(width, 0.05, 1) * (0.5 + 1.1 * swell * swell);
      }}
      x={(t) => {
        const L = duration > 0 ? duration : 1.2;
        const hd = clamp(hold, 0, L * 0.6);
        const half = (L - hd) / 2;
        const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
        const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
        const swell = reveal > 0 ? 1 - reveal : cover;
        return (ease('inOutCubic', reveal > 0 ? 0.5 + 0.5 * reveal : 0.5 * cover, 1) - 0.5) * 1920 * 2.2;
      }}
    />
  </Group>
);
