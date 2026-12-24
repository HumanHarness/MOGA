// <word-swap> (examples/kinetic-type/components/word-swap): one line whose key word swaps: "Make it [faster → clearer
// → yours]". The lead rises in word by word, the first word with it, then every `every` seconds the word in the slot
// leaves through the top as the next rises in on a spring, the slot easing to its width (or a keyed `index` picks the
// word: its whole part the word, its fraction the swap under way). `look` pill sets the word in a primary-container
// pill. Sizes are at 1080p (112 px unless `size`; the converter gives the stage's size for the line's length).
//
// The slot is a box in a Row, its words shown through a mask (rounded for the pill),
// between the lead and the trail; its width is read from an unseen copy of each word
// (`sizer`), and the space beside it from an unseen "M M" less "MM".
import WordSwapBlock from './word-swap/block.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":6}};

export const params = {
  lead: { type: 'string', default: 'Make it', group: 'Text', translate: true },
  words: { type: 'list', default: ['faster', 'clearer', 'yours'], group: 'Text', translate: true },
  trail: { type: 'string', default: '', group: 'Text', translate: true },
  look: { type: 'string', default: 'plain', group: 'Look' },
  every: { type: 'number', default: 1.4, min: 0.6, group: 'Timing' },
  index: { type: 'number', default: -1, min: -1, group: 'Timing' },
  size: { type: 'number', default: 0, min: 0, max: 320, group: 'Look' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  focus: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
};

export default () => (
  <Group id="root">
    <WordSwapBlock
      id="block"
      blur={(t) => (1 - clamp(focus, 0, 1)) * 10}
      delay={delay}
      every={every}
      exit={exit}
      hold={hold}
      index={index}
      lead={lead}
      look={look}
      opacity={(t) => 0.3 + 0.7 * clamp(focus, 0, 1)}
      scale={(t) => 0.94 + 0.06 * clamp(focus, 0, 1)}
      size={size}
      trail={trail}
      words={words}
    />
  </Group>
);
