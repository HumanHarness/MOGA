// <light-sweep> (examples/transitions/components/light-sweep): a band of light crosses the frame at a slant. Ahead of
// it the picture is untouched; under it the picture burns bright and soft; at the cut the band is widest and the frame
// flashes to the scheme's lightest surface for a frame or two; then it carries on out the far side over the new shot.
// Light edged with a tint of the primary colour, so it reads on a light ground as well as a dark one. Place it over the
// whole frame, on top, centred on the cut (about 1.2 s, the cut at its middle).
//
// The stage's backdrop filter (brightness, saturate, blur of what is under the band; brightness 1.1 → 1.8 is about 0.14 → 0.85 stops of exposure) is a <Grade> holding the band: it
// grades only what is behind its shapes. Its core, a gradient of the primary at 22% and the bright surface at 92%, is
// two gradients here (the format has no color-mix). Motion blur is the engine's 180° shutter (the stage's default).
// `progress` below 0 runs on the element's clock; keyed 0 → 1 it covers and 1 → 2 it uncovers.
// The frame group does not clip: a clipped group is drawn on its own, so a <Grade> inside it would see nothing behind.
// prettier-ignore
export const meta = {"preview":{"duration":2.4}};
export const params = {
  angle: { type: 'number', default: 18, min: -60, max: 60, group: 'Look' },
  width: { type: 'number', default: 0.35, min: 0.05, max: 1, group: 'Look' },
  flash: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  hold: { type: 'number', default: 0.04, min: 0, max: 0.5, group: 'Timing' },
  progress: { type: 'number', default: -1, min: -1, max: 2, group: 'Timing' },
};

export default () => (
  <Group id="frame" x={-960} y={-540}>
    <Group id="rig" x={960} y={540} rotate={angle}>
      <Grade
        id="burn"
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
        opacity={(t) => {
          const L = duration > 0 ? duration : 1.2;
          const hd = clamp(hold, 0, L * 0.6);
          const half = (L - hd) / 2;
          const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
          const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
          const swell = reveal > 0 ? 1 - reveal : cover;
          return clamp(min(cover * 4, (1 - reveal) * 4), 0, 1);
        }}
      >
        <Rect
          id="under"
          h={2160}
          fill="#000"
          x={(t) => {
            const L = duration > 0 ? duration : 1.2;
            const hd = clamp(hold, 0, L * 0.6);
            const half = (L - hd) / 2;
            const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
            const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
            const swell = reveal > 0 ? 1 - reveal : cover;
            return (ease('inOutCubic', reveal > 0 ? 0.5 + 0.5 * reveal : 0.5 * cover, 1) - 0.5) * 1920 * 2.2;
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
        />
      </Grade>
      <Rect
        id="tint"
        h={2160}
        fill="linear-gradient(90deg, transparent, {md.sys.color.primary} 30%, {md.sys.color.primary} 70%, transparent)"
        motionBlur={180}
        x={(t) => {
          const L = duration > 0 ? duration : 1.2;
          const hd = clamp(hold, 0, L * 0.6);
          const half = (L - hd) / 2;
          const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
          const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
          const swell = reveal > 0 ? 1 - reveal : cover;
          return (ease('inOutCubic', reveal > 0 ? 0.5 + 0.5 * reveal : 0.5 * cover, 1) - 0.5) * 1920 * 2.2;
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
      />
      <Rect
        id="core"
        h={2160}
        fill="linear-gradient(90deg, transparent 30%, {md.sys.color.surface-bright} 50%, transparent 70%)"
        motionBlur={180}
        x={(t) => {
          const L = duration > 0 ? duration : 1.2;
          const hd = clamp(hold, 0, L * 0.6);
          const half = (L - hd) / 2;
          const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
          const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
          const swell = reveal > 0 ? 1 - reveal : cover;
          return (ease('inOutCubic', reveal > 0 ? 0.5 + 0.5 * reveal : 0.5 * cover, 1) - 0.5) * 1920 * 2.2;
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
      />
    </Group>
    <Rect
      id="wash"
      x={960}
      y={540}
      w={1920}
      h={1080}
      fill="{md.sys.color.surface-bright}"
      opacity={(t) => {
        const L = duration > 0 ? duration : 1.2;
        const hd = clamp(hold, 0, L * 0.6);
        const half = (L - hd) / 2;
        const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
        const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
        const swell = reveal > 0 ? 1 - reveal : cover;
        const k = swell * swell;
        return clamp(flash, 0, 1) * (cover >= 1 && reveal <= 0 ? 1 : reveal > 0 ? pow(1 - reveal, 6) : pow(cover, 8));
      }}
    />
  </Group>
);
