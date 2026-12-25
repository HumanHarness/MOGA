// <callout-note> (examples/product-ui/components/callout-note): an annotation that points at something: a dot pops on
// the target, a line draws out from it, and a label lands at the line's end. The target pulses softly while it is
// shown; everything folds away over the last 0.35 s. Put it over the whole frame: it fills a `width` × `height` box
// centred where it is placed, and its target (`tx`, `ty`) and the label's anchor (`lx`, `ly`) are in that box's pixels
// from its top-left corner, as the stage's are; both keyable.
//
// `accent` is a colour (the primary colour unless given); the label's ink on it is `onAccent`, white on a colour of
// one's own, which the converter works out (`implied` in engine/convert.ts). The dot and label pop on the stage's felt
// spring (bounce 0.25 over half a second), the line draws 0.12 s in over 0.5 s, the label lands 0.42 s in.
import CalloutNoteNote from './callout-note/note.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":3}};

export const params = {
  text: { type: 'string', default: 'Live preview', group: 'Text', translate: true },
  tx: { type: 'number', default: 900, group: 'Points' },
  ty: { type: 'number', default: 560, group: 'Points' },
  lx: { type: 'number', default: 1180, group: 'Points' },
  ly: { type: 'number', default: 420, group: 'Points' },
  look: { type: 'string', default: 'pill', group: 'Look' },
  accent: { type: 'color', default: '{md.sys.color.primary}', group: 'Look' },
  onAccent: { type: 'color', default: '{md.sys.color.on-primary}', group: 'Look' },
  size: { type: 'number', default: 1, min: 0.4, max: 4, group: 'Look' },
  pulse: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  width: { type: 'number', default: 1920, min: 1, group: 'Box' },
  height: { type: 'number', default: 1080, min: 1, group: 'Box' },
};

export default () => (
  <Group id="root">
    <CalloutNoteNote
      id="note"
      accent={accent}
      height={height}
      look={look}
      lx={lx}
      ly={ly}
      onAccent={onAccent}
      pulse={pulse}
      size={size}
      text={text}
      tx={tx}
      ty={ty}
      x={-width / 2}
      y={-height / 2}
    />
  </Group>
);
