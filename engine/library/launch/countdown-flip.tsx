// <countdown-flip> (examples/launch/components/countdown-flip): 3, 2, 1 on a split-flap card: each second the top half
// of the number folds down over the next, with a ring round the card draining as the second runs out; on zero the word
// ("Live") pops out of the card on a spring and the ring bursts outward. Holds with a slow push and leaves together.
// Sizes are at 1080p (the card's number 300 px), centred where it is placed.
//
// Each expression repeats the countdown's timeline: second i starts `delay` + i × `each` in, its flip takes the first
// 40 % of it (at most 0.32 s): the old top folds down (0 → -90°), then the new bottom unfolds (90° → 0).
// prettier-ignore
export const meta = {"preview":{"duration":5}};
export const params = {
  from: { type: 'number', default: 3, min: 1, max: 99, group: 'Text' },
  word: { type: 'string', default: 'Live', group: 'Text', translate: true },
  each: { type: 'number', default: 1, min: 0.4, group: 'Timing' },
  delay: { type: 'number', default: 0.4, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  focus: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
};

export default () => (
  <Group
    id="stage"
    scale={(t) => {
      const zeroAt = delay + max(1, min(99, floor(from + 0.5))) * max(0.4, each);
      const landed = zeroAt + 0.6;
      const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
      const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
      const drift = clamp((t - landed) / max(1, out - landed + 1), 0, 1);
      return (1 + 0.02 * (0.5 - cos(PI * drift) / 2)) * (0.94 + 0.06 * clamp(focus, 0, 1)) * (1 - l * 0.05);
    }}
    opacity={(t) => {
      const zeroAt = delay + max(1, min(99, floor(from + 0.5))) * max(0.4, each);
      const landed = zeroAt + 0.6;
      const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
      const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
      return (0.3 + 0.7 * clamp(focus, 0, 1)) * (1 - l);
    }}
    blur={(t) => (1 - clamp(focus, 0, 1)) * 10}
  >
    <Group
      id="ring"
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
    >
      <Ellipse
        id="track"
        w={(t) =>
          0.94 * (sqrt((max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255) * (max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255) + 330 * 330) + 80)
        }
        h={(t) =>
          0.94 * (sqrt((max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255) * (max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255) + 330 * 330) + 80)
        }
        stroke="{md.sys.color.surface-container-high}"
        strokeWidth={9.4}
      />
      <Ellipse
        id="arc"
        rotate={-90}
        w={(t) =>
          0.94 * (sqrt((max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255) * (max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255) + 330 * 330) + 80)
        }
        h={(t) =>
          0.94 * (sqrt((max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255) * (max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255) + 330 * 330) + 80)
        }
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
      />
    </Group>
    <Group
      id="card"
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
    >
      <Group
        id="top-box"
        x={(t) => -(max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255) / 2}
        y={-165}
        w={(t) => (max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255)}
        h={165}
        clip
      >
        <Rect
          id="top-bg"
          x={(t) => (max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255) / 2}
          y={82.5}
          w={(t) => (max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255)}
          h={165}
          radiusTopLeft={36}
          radiusTopRight={36}
          fill="{md.sys.color.surface-container-highest}"
        />
        <Text
          id="top-num"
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
          x={(t) => (max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255) / 2}
          y={165}
          font="flex"
          size={300}
          weight={800}
          lineHeight={1}
          color="{md.sys.color.on-surface}"
        />
      </Group>
      <Group
        id="bottom-box"
        x={(t) => -(max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255) / 2}
        y={0}
        w={(t) => (max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255)}
        h={165}
        clip
      >
        <Rect
          id="bottom-bg"
          x={(t) => (max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255) / 2}
          y={82.5}
          w={(t) => (max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255)}
          h={165}
          radiusBottomLeft={36}
          radiusBottomRight={36}
          fill="{md.sys.color.surface-container-highest}"
        />
        <Text
          id="bottom-num"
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
          x={(t) => (max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255) / 2}
          y={0}
          font="flex"
          size={300}
          weight={800}
          lineHeight={1}
          color="{md.sys.color.on-surface}"
        />
      </Group>
      <Group
        id="flap-top"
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
      >
        <Group
          id="flap-top-box"
          x={(t) => -(max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255) / 2}
          y={-165}
          w={(t) => (max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255)}
          h={165}
          clip
        >
          <Rect
            id="flap-top-bg"
            x={(t) => (max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255) / 2}
            y={82.5}
            w={(t) => (max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255)}
            h={165}
            radiusTopLeft={36}
            radiusTopRight={36}
            fill="{md.sys.color.surface-container-highest}"
          />
          <Text
            id="flap-top-num"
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
              return old;
            }}
            x={(t) => (max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255) / 2}
            y={165}
            font="flex"
            size={300}
            weight={800}
            lineHeight={1}
            color="{md.sys.color.on-surface}"
          />
        </Group>
      </Group>
      <Group
        id="flap-bottom"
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
      >
        <Group
          id="flap-bottom-box"
          x={(t) => -(max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255) / 2}
          y={0}
          w={(t) => (max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255)}
          h={165}
          clip
        >
          <Rect
            id="flap-bottom-bg"
            x={(t) => (max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255) / 2}
            y={82.5}
            w={(t) => (max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255)}
            h={165}
            radiusBottomLeft={36}
            radiusBottomRight={36}
            fill="{md.sys.color.surface-container-highest}"
          />
          <Text
            id="flap-bottom-num"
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
            x={(t) => (max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255) / 2}
            y={0}
            font="flex"
            size={300}
            weight={800}
            lineHeight={1}
            color="{md.sys.color.on-surface}"
          />
        </Group>
      </Group>
      <Rect id="seam" w={(t) => (max(1, min(99, floor(from + 0.5))) >= 10 ? 375 : 255)} h={3.6} fill="{md.sys.color.surface}" />
    </Group>
    <Text
      id="word"
      when={!empty(word)}
      text={word}
      font="flex"
      size={260}
      weight={800}
      lineHeight={1}
      letterSpacing={-0.03}
      color="{md.sys.color.primary}"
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
    />
  </Group>
);
