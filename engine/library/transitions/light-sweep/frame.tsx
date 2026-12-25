import LightSweepRig from './rig.tsx';

export const params = {
  angle: { type: 'number', default: 18, min: -60, max: 60, group: 'Look' },
  width: { type: 'number', default: 0.35, min: 0.05, max: 1, group: 'Look' },
  flash: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  hold: { type: 'number', default: 0.04, min: 0, max: 0.5, group: 'Timing' },
  progress: { type: 'number', default: -1, min: -1, max: 2, group: 'Timing' },
};

export default () => (
  <Group id="root">
    <LightSweepRig id="rig" hold={hold} progress={progress} rotate={angle} width={width} x={960} y={540} />
    <Rect
      id="wash"
      fill="{md.sys.color.surface-bright}"
      h={1080}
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
      w={1920}
      x={960}
      y={540}
    />
  </Group>
);
