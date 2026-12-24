// <hub-spokes> (examples/callouts/components/hub-spokes): one thing at the centre and what connects to it. The hub
// pops in, then spokes draw out to the items around it one after another, clockwise from the top, each item popping in
// as its spoke arrives, and a small pulse runs out along each spoke while it holds. Keyframe `focus` to push it back.
// Sizes are at 1080p (1em = 1px), in a 1920 × 1080 box centred where it is placed.
//
// The stage takes the items as one string ("Figma, Slack, Notion"); the converter passes them as a list (`listed` in
// engine/convert.ts). `items.map` draws each item with its spoke and pulse, seated on an ellipse by its own size. The
// hub's ring is the primary colour at 0.27, as light in linear light as the stage's 18 % sRGB mix. Each expression
// repeats the timeline: the hub pops `delay` seconds in, the spokes start 0.4 s later `every` seconds apart; it holds
// 1.5 s at least (or `hold` seconds) and leaves so it is gone at the element's end.
import HubSpokesStage from './hub-spokes/stage.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":4}};

export const params = {
  center: { type: 'string', default: 'MOGA', group: 'Text', translate: true },
  items: { type: 'list', default: ['Figma', 'Slack', 'Notion', 'GitHub', 'Linear', 'Drive'], group: 'Text', translate: true },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  every: { type: 'number', default: 0.18, min: 0.08, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  focus: { type: 'number', default: 1, group: 'Look' },
};

export default () => (
  <Group id="root">
    <HubSpokesStage
      id="stage"
      blur={(t) => (1 - clamp(focus, 0, 1)) * 10}
      center={center}
      delay={delay}
      every={every}
      exit={exit}
      focus={focus}
      hold={hold}
      items={items}
      scale={(t) => {
        const each = max(0.08, every);
        const landed = delay + 0.4 + each * max(0, items.length - 1) + 0.45 + 0.4;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        const drift = clamp((t - landed) / max(1, out - landed + 1), 0, 1);
        return (1 + 0.015 * (0.5 - cos(PI * drift) / 2)) * (0.94 + 0.06 * clamp(focus, 0, 1));
      }}
      y={(t) => {
        const each = max(0.08, every);
        const landed = delay + 0.4 + each * max(0, items.length - 1) + 0.45 + 0.4;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        return 54 + l * 40;
      }}
    />
  </Group>
);
