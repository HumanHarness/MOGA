// <url-reveal> (examples/launch/components/url-reveal): where to get it, the last thing a launch says: an address bar
// grows out of a dot, the address types itself in with a blinking caret, a pointer glides in and clicks, and the bar
// answers the click with a ripple of the primary colour; the kicker ("Available now") rises above it. Holds with a slow
// push and leaves together. Sizes are at 1080p (the address 120 px, smaller when it would pass 62 % of the width),
// centred where it is placed.
//
// Each expression repeats the reveal's timeline: the bar springs open `delay` in, the address types from 0.85 s later a
// character every 70 ms (the whole address within 1.4 s), the pointer clicks 0.55 s after the last one. The address
// is measured whole by an unseen copy (`measure`), so the bar knows its final width from the first frame.
import UrlRevealStage from './url-reveal/stage.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":4}};

export const params = {
  url: { type: 'string', default: 'lumen.app', group: 'Text', translate: true },
  kicker: { type: 'string', default: 'Available now', group: 'Text', translate: true },
  click: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  focus: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
};

export default () => (
  <Group id="root">
    <UrlRevealStage
      id="stage"
      blur={(t) => (1 - clamp(focus, 0, 1)) * 10}
      click={click}
      delay={delay}
      kicker={kicker}
      opacity={(t) => {
        const px = 120 * min(1, 1190.4 / max(1, size('stage/measure').w));
        const barH = px * 1.9;
        const pad = barH * 0.42;
        const barW = pad + px * 1.35 + (size('stage/measure').w * px) / 120 + px * 0.2 + pad;
        const ea = min(0.07, 1.4 / max(1, len(url)));
        const typeFrom = delay + 0.85;
        const typedAt = typeFrom + ea * len(url);
        const clickAt = typedAt + 0.55;
        const g = t > delay ? ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay, 1) : 0;
        const open = clamp(ease('out(3)', t - delay - 0.25, 0.7), 0, 1);
        const bw = (barH + (barW - barH) * open) * clamp(g, 0, 1.2);
        const bh = barH * clamp(g, 0, 1.2);
        const landed = click > 0 ? clickAt + 0.7 : typedAt + 0.3;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        return (0.3 + 0.7 * clamp(focus, 0, 1)) * (1 - l);
      }}
      scale={(t) => {
        const px = 120 * min(1, 1190.4 / max(1, size('stage/measure').w));
        const barH = px * 1.9;
        const pad = barH * 0.42;
        const barW = pad + px * 1.35 + (size('stage/measure').w * px) / 120 + px * 0.2 + pad;
        const ea = min(0.07, 1.4 / max(1, len(url)));
        const typeFrom = delay + 0.85;
        const typedAt = typeFrom + ea * len(url);
        const clickAt = typedAt + 0.55;
        const g = t > delay ? ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay, 1) : 0;
        const open = clamp(ease('out(3)', t - delay - 0.25, 0.7), 0, 1);
        const bw = (barH + (barW - barH) * open) * clamp(g, 0, 1.2);
        const bh = barH * clamp(g, 0, 1.2);
        const landed = click > 0 ? clickAt + 0.7 : typedAt + 0.3;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        const drift = clamp((t - landed) / max(1, out - landed + 1), 0, 1);
        return (1 + 0.02 * (0.5 - cos(PI * drift) / 2)) * (0.94 + 0.06 * clamp(focus, 0, 1)) * (1 - l * 0.05);
      }}
      url={url}
    />
  </Group>
);
