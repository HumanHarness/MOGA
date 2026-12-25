// <type-writer> (examples/kinetic-type/components/type-writer): text typed out key by key with a caret, as plain
// type, in a search field or on a terminal line. The keystrokes keep a human rhythm (0.7–1.3 of 1/cps each, a beat
// longer after a space or a stop), the caret holds solid while typing and blinks once it rests, and it leaves by
// fading or by erasing back at a held backspace's pace. Sizes are at 1080p (96 or 72 px plain, 64 in a box, unless
// `size`).
//
// `keys` is each character's keystroke in seconds from the start of typing: the converter works it out from the text
// and `cps` with the stage's own hash, so the rhythm is the stage's; it also sets `theme`. The text is a `typed` Text, one for each look's
// font and weight (its last character half shown on its keystroke, whole three frames later); the caret follows its
// width, and the box is as wide as the whole text (an unseen copy, `full-…`) from the start, as the stage's is.
import TypeWriterBlock from './type-writer/block.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":4.2}};

export const params = {
  text: { type: 'string', default: 'trymoga.app', group: 'Text', translate: true },
  keys: { type: 'list', default: [], group: 'Timing' },
  look: { type: 'string', default: 'plain', group: 'Look' },
  cps: { type: 'number', default: 14, min: 4, max: 40, group: 'Timing' },
  size: { type: 'number', default: 0, min: 0, max: 320, group: 'Look' },
  align: { type: 'string', default: 'center', group: 'Look' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'string', default: 'fade', group: 'Timing' },
  theme: { type: 'string', default: 'light', group: 'Look' },
  focus: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
};

export default () => (
  <Group id="root">
    <TypeWriterBlock
      id="block"
      align={align}
      blur={(t) => (1 - clamp(focus, 0, 1)) * 10}
      cps={cps}
      delay={delay}
      exit={exit}
      hold={hold}
      keys={keys}
      look={look}
      opacity={(t) => 0.3 + 0.7 * clamp(focus, 0, 1)}
      scale={(t) => 0.94 + 0.06 * clamp(focus, 0, 1)}
      size={size}
      text={text}
      theme={theme}
    />
  </Group>
);
