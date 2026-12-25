import SubtitleLine from '@moga/motion/subtitle-line.tsx';

export default () => (
  <Group id="root">
    <SubtitleLine
      id="line-1"
      duration={7.9}
      lift={[
        { at: 0, value: 0 },
        { at: 0.466667, value: 0 },
        { at: 0.5, value: 43.84 },
        { at: 0.533333, value: 106.32 },
        { at: 0.566667, value: 149.73 },
        { at: 0.6, value: 173.35 },
        { at: 0.633333, value: 184.27 },
        { at: 0.666667, value: 188.6 },
        { at: 0.7, value: 190 },
        { at: 0.733333, value: 190.29 },
        { at: 0.833333, value: 190.07 },
        { at: 0.9, value: 190.01 },
        { at: 1.533333, value: 190 },
        { at: 6, value: 190 },
        { at: 6.033333, value: 146.16 },
        { at: 6.066667, value: 83.68 },
        { at: 6.1, value: 40.27 },
        { at: 6.133333, value: 16.65 },
        { at: 6.166667, value: 5.7257 },
        { at: 6.2, value: 1.3956 },
        { at: 6.233333, value: -0.0006 },
        { at: 6.266667, value: -0.2859 },
        { at: 6.366667, value: -0.0704 },
        { at: 6.433333, value: -0.0107 },
        { at: 7.066667, value: 0 },
        { at: 7.466667, value: 0 },
      ]}
      text="The engine might act upon other things besides number."
      when={(t) => {
        const f = floor((t - 0) * 30 + 0.5) / 30;
        return f >= 0.4 && f < 4;
      }}
    />
    <SubtitleLine
      id="line-2"
      duration={7.9}
      lift={[
        { at: 0, value: 0 },
        { at: 0.466667, value: 0 },
        { at: 0.5, value: 43.84 },
        { at: 0.533333, value: 106.32 },
        { at: 0.566667, value: 149.73 },
        { at: 0.6, value: 173.35 },
        { at: 0.633333, value: 184.27 },
        { at: 0.666667, value: 188.6 },
        { at: 0.7, value: 190 },
        { at: 0.733333, value: 190.29 },
        { at: 0.833333, value: 190.07 },
        { at: 0.9, value: 190.01 },
        { at: 1.533333, value: 190 },
        { at: 6, value: 190 },
        { at: 6.033333, value: 146.16 },
        { at: 6.066667, value: 83.68 },
        { at: 6.1, value: 40.27 },
        { at: 6.133333, value: 16.65 },
        { at: 6.166667, value: 5.7257 },
        { at: 6.2, value: 1.3956 },
        { at: 6.233333, value: -0.0006 },
        { at: 6.266667, value: -0.2859 },
        { at: 6.366667, value: -0.0704 },
        { at: 6.433333, value: -0.0107 },
        { at: 7.066667, value: 0 },
        { at: 7.466667, value: 0 },
      ]}
      text="It weaves algebraic patterns"
      when={(t) => {
        const f = floor((t - 0) * 30 + 0.5) / 30;
        return f >= 4.066667 && f < 6;
      }}
    />
    <SubtitleLine
      id="line-3"
      duration={7.9}
      lift={[
        { at: 0, value: 0 },
        { at: 0.466667, value: 0 },
        { at: 0.5, value: 43.84 },
        { at: 0.533333, value: 106.32 },
        { at: 0.566667, value: 149.73 },
        { at: 0.6, value: 173.35 },
        { at: 0.633333, value: 184.27 },
        { at: 0.666667, value: 188.6 },
        { at: 0.7, value: 190 },
        { at: 0.733333, value: 190.29 },
        { at: 0.833333, value: 190.07 },
        { at: 0.9, value: 190.01 },
        { at: 1.533333, value: 190 },
        { at: 6, value: 190 },
        { at: 6.033333, value: 146.16 },
        { at: 6.066667, value: 83.68 },
        { at: 6.1, value: 40.27 },
        { at: 6.133333, value: 16.65 },
        { at: 6.166667, value: 5.7257 },
        { at: 6.2, value: 1.3956 },
        { at: 6.233333, value: -0.0006 },
        { at: 6.266667, value: -0.2859 },
        { at: 6.366667, value: -0.0704 },
        { at: 6.433333, value: -0.0107 },
        { at: 7.066667, value: 0 },
        { at: 7.466667, value: 0 },
      ]}
      text="just as the loom weaves flowers and leaves."
      when={(t) => {
        const f = floor((t - 0) * 30 + 0.5) / 30;
        return f >= 6.066667 && f < 9.333333;
      }}
    />
  </Group>
);
