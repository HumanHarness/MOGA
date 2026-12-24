import CountdownFlipCard from './card.tsx';

export const params = {
  from: { type: 'number', default: 3, min: 1, max: 99, group: 'Text' },
  word: { type: 'string', default: 'Live', group: 'Text', translate: true },
  each: { type: 'number', default: 1, min: 0.4, group: 'Timing' },
  delay: { type: 'number', default: 0.4, min: 0, group: 'Timing' },
};

export default () => (
  <Group id="root">
    <Layer
      id="ring"
      opacity={(t) => {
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
        const burst = done ? clamp(ease('out(3)', t - zeroAt, 0.6), 0, 1) : 0;
        return (t > delay - 0.35 ? 1 : 0) * (1 - burst);
      }}
      scale={(t) => {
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
        const burst = done ? clamp(ease('out(3)', t - zeroAt, 0.6), 0, 1) : 0;
        return (0.7 + 0.3 * enter) * (1 + burst * 0.3);
      }}
    >
      <Ellipse
        id="track"
        h={(t) =>
          0.94 * (sqrt((max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255) * (max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255) + 330 * 330) + 80)
        }
        stroke="{md.sys.color.surface-container-high}"
        strokeWidth={9.4}
        w={(t) =>
          0.94 * (sqrt((max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255) * (max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255) + 330 * 330) + 80)
        }
      />
      <Ellipse
        id="arc"
        h={(t) =>
          0.94 * (sqrt((max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255) * (max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255) + 330 * 330) + 80)
        }
        rotate={-90}
        stroke="{md.sys.color.primary}"
        strokeWidth={9.4}
        trimEnd={(t) => {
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
          const s = t < delay ? 0 : (t - delay) / ea - floor((t - delay) / ea);
          return done ? 0 : 1 - s;
        }}
        w={(t) =>
          0.94 * (sqrt((max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255) * (max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255) + 330 * 330) + 80)
        }
      />
      <Draw id="draw" in={[ref('track'), ref('arc')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <CountdownFlipCard
      id="card"
      blur={(t) => {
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
        return (1 - enter) * 14;
      }}
      delay={delay}
      each={each}
      from={from}
      opacity={(t) => {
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
        return (t > delay - 0.35 ? clamp((t - delay + 0.35) / 0.06, 0, 1) : 0) * (1 - away);
      }}
      scale={(t) => {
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
        return (1.6 - 0.6 * enter) * (1 - away * 0.4);
      }}
    />
    <Text
      id="word"
      color="{md.sys.color.primary}"
      font="flex"
      letterSpacing={-0.03}
      lineHeight={1}
      opacity={(t) => {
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
        return done ? clamp((t - zeroAt - 0.08) / 0.1, 0, 1) : 0;
      }}
      scale={(t) => {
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
        return done ? max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', t - zeroAt - 0.08, 1)) : 0;
      }}
      size={260}
      text={word}
      weight={800}
      when={!empty(word)}
    />
  </Group>
);
