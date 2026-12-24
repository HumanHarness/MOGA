import CountdownFlipFlapTop from './flap-top.tsx';
import CountdownFlipFlapBottom from './flap-bottom.tsx';

export const params = {
  from: { type: 'number', default: 3, min: 1, max: 99, group: 'Text' },
  each: { type: 'number', default: 1, min: 0.4, group: 'Timing' },
  delay: { type: 'number', default: 0.4, min: 0, group: 'Timing' },
};

export default () => (
  <Group id="root">
    <Layer
      id="top-box"
      clip={true}
      h={165}
      w={(t) => (max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255)}
      x={(t) => -(max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255) / 2}
      y={-165}
    >
      <Rect
        id="top-bg"
        fill="{md.sys.color.surface-container-highest}"
        h={165}
        radiusTopLeft={36}
        radiusTopRight={36}
        w={(t) => (max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255)}
        x={(t) => (max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255) / 2}
        y={82.5}
      />
      <Text
        id="top-num"
        color="{md.sys.color.on-surface}"
        font="flex"
        lineHeight={1}
        size={300}
        text="{}"
        value={(t) => {
          const fr = max(1, min(99, floor(from + 0.5)));
          const ea = max(0.4, each);
          const flip = min(0.32, ea * 0.4);
          const zeroAt = delay + fr * ea;
          const done = t >= zeroAt;
          const sec = floor((t - delay) / ea);
          const n = t < delay ? fr : max(0, fr - sec);
          const prev = t < delay || sec < 0.5 ? fr : min(fr, n + 1);
          const k = t < delay || sec < 0.5 ? 1 : clamp((t - delay - sec * ea) / flip, 0, 1);
          const shown = done ? 1 : n;
          const old = done ? 1 : prev;
          const enter = clamp(ease('outExpo', t - delay + 0.35, 0.32), 0, 1);
          const away = done ? clamp(ease('in(3)', t - zeroAt, 0.4), 0, 1) : 0;
          return shown;
        }}
        weight={800}
        x={(t) => (max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255) / 2}
        y={165}
      />
      <Draw id="draw" in={[ref('top-bg'), ref('top-num')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Layer
      id="bottom-box"
      clip={true}
      h={165}
      w={(t) => (max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255)}
      x={(t) => -(max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255) / 2}
      y={0}
    >
      <Rect
        id="bottom-bg"
        fill="{md.sys.color.surface-container-highest}"
        h={165}
        radiusBottomLeft={36}
        radiusBottomRight={36}
        w={(t) => (max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255)}
        x={(t) => (max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255) / 2}
        y={82.5}
      />
      <Text
        id="bottom-num"
        color="{md.sys.color.on-surface}"
        font="flex"
        lineHeight={1}
        size={300}
        text="{}"
        value={(t) => {
          const fr = max(1, min(99, floor(from + 0.5)));
          const ea = max(0.4, each);
          const flip = min(0.32, ea * 0.4);
          const zeroAt = delay + fr * ea;
          const done = t >= zeroAt;
          const sec = floor((t - delay) / ea);
          const n = t < delay ? fr : max(0, fr - sec);
          const prev = t < delay || sec < 0.5 ? fr : min(fr, n + 1);
          const k = t < delay || sec < 0.5 ? 1 : clamp((t - delay - sec * ea) / flip, 0, 1);
          const shown = done ? 1 : n;
          const old = done ? 1 : prev;
          const enter = clamp(ease('outExpo', t - delay + 0.35, 0.32), 0, 1);
          const away = done ? clamp(ease('in(3)', t - zeroAt, 0.4), 0, 1) : 0;
          return k >= 1 ? shown : old;
        }}
        weight={800}
        x={(t) => (max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255) / 2}
        y={0}
      />
      <Draw id="draw" in={[ref('bottom-bg'), ref('bottom-num')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <CountdownFlipFlapTop
      id="flap-top"
      delay={delay}
      each={each}
      from={from}
      perspective={1800}
      rotateX={(t) => {
        const fr = max(1, min(99, floor(from + 0.5)));
        const ea = max(0.4, each);
        const flip = min(0.32, ea * 0.4);
        const zeroAt = delay + fr * ea;
        const done = t >= zeroAt;
        const sec = floor((t - delay) / ea);
        const n = t < delay ? fr : max(0, fr - sec);
        const prev = t < delay || sec < 0.5 ? fr : min(fr, n + 1);
        const k = t < delay || sec < 0.5 ? 1 : clamp((t - delay - sec * ea) / flip, 0, 1);
        const shown = done ? 1 : n;
        const old = done ? 1 : prev;
        const enter = clamp(ease('outExpo', t - delay + 0.35, 0.32), 0, 1);
        const away = done ? clamp(ease('in(3)', t - zeroAt, 0.4), 0, 1) : 0;
        return -90 * ease('in(2)', clamp(k * 2, 0, 1));
      }}
      when={(t) => {
        const fr = max(1, min(99, floor(from + 0.5)));
        const ea = max(0.4, each);
        const flip = min(0.32, ea * 0.4);
        const zeroAt = delay + fr * ea;
        const done = t >= zeroAt;
        const sec = floor((t - delay) / ea);
        const n = t < delay ? fr : max(0, fr - sec);
        const prev = t < delay || sec < 0.5 ? fr : min(fr, n + 1);
        const k = t < delay || sec < 0.5 ? 1 : clamp((t - delay - sec * ea) / flip, 0, 1);
        const shown = done ? 1 : n;
        const old = done ? 1 : prev;
        const enter = clamp(ease('outExpo', t - delay + 0.35, 0.32), 0, 1);
        const away = done ? clamp(ease('in(3)', t - zeroAt, 0.4), 0, 1) : 0;
        return k < 0.5;
      }}
    />
    <CountdownFlipFlapBottom
      id="flap-bottom"
      delay={delay}
      each={each}
      from={from}
      perspective={1800}
      rotateX={(t) => {
        const fr = max(1, min(99, floor(from + 0.5)));
        const ea = max(0.4, each);
        const flip = min(0.32, ea * 0.4);
        const zeroAt = delay + fr * ea;
        const done = t >= zeroAt;
        const sec = floor((t - delay) / ea);
        const n = t < delay ? fr : max(0, fr - sec);
        const prev = t < delay || sec < 0.5 ? fr : min(fr, n + 1);
        const k = t < delay || sec < 0.5 ? 1 : clamp((t - delay - sec * ea) / flip, 0, 1);
        const shown = done ? 1 : n;
        const old = done ? 1 : prev;
        const enter = clamp(ease('outExpo', t - delay + 0.35, 0.32), 0, 1);
        const away = done ? clamp(ease('in(3)', t - zeroAt, 0.4), 0, 1) : 0;
        return 90 * (1 - ease('out(2)', clamp(k * 2 - 1, 0, 1)));
      }}
      when={(t) => {
        const fr = max(1, min(99, floor(from + 0.5)));
        const ea = max(0.4, each);
        const flip = min(0.32, ea * 0.4);
        const zeroAt = delay + fr * ea;
        const done = t >= zeroAt;
        const sec = floor((t - delay) / ea);
        const n = t < delay ? fr : max(0, fr - sec);
        const prev = t < delay || sec < 0.5 ? fr : min(fr, n + 1);
        const k = t < delay || sec < 0.5 ? 1 : clamp((t - delay - sec * ea) / flip, 0, 1);
        const shown = done ? 1 : n;
        const old = done ? 1 : prev;
        const enter = clamp(ease('outExpo', t - delay + 0.35, 0.32), 0, 1);
        const away = done ? clamp(ease('in(3)', t - zeroAt, 0.4), 0, 1) : 0;
        return k >= 0.5;
      }}
    />
    <Rect id="seam" fill="{md.sys.color.surface}" h={3.6} w={(t) => (max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255)} />
  </Group>
);
