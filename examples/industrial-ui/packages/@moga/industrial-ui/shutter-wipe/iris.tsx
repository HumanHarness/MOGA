export const params = {
  hold: { type: 'number', default: 0.12, min: 0, group: 'Timing' },
  progress: { type: 'number', default: -1, min: -1, max: 2, group: 'Timing' },
  boxW: { type: 'number', default: 1920, group: 'Box' },
  boxH: { type: 'number', default: 1080, group: 'Box' },
  paperColor: { type: 'color', default: 'light-dark(#F4F4F2, #191919)', group: 'Colour' },
};

export default () => (
  <Group id="root">
    <Path
      id="iris-window"
      d="M-57.08,-32H75V14.08L57.08,32H-75V-14.08Z"
      fill="#fff"
      off={true}
      scale={(t) => {
        const D = duration > 0 ? duration : 0.9;
        const hd = clamp(hold, 0, D / 2);
        const half = (D - hd) / 2;
        const pr = clamp(progress >= 0 ? progress : t < half ? t / half : t < half + hd ? 1 : 1 + (t - half - hd) / half, 0, 2);
        const kc = ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp(pr, 0, 1));
        const ko = ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp(pr - 1, 0, 1));
        const big = sqrt(boxW * boxW + boxH * boxH) * 1.15;
        const ww = pr <= 1 ? big + (150 - big) * kc : 150 + (big - 150) * ko;
        return ww / 150;
      }}
    />
    <Rect id="iris-paper" fill={paperColor} h={(t) => boxH - 96} matte={ref('iris-window')} matteMode="inverse" w={(t) => boxW - 96} />
  </Group>
);
