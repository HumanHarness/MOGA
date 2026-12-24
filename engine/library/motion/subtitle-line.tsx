// One line of <subtitle-track> (examples/motion/components/subtitle-track): light words on a dark plate, centred in
// the title-safe area at the bottom (or top) of the frame. A subtitle track in TSX is its lines, each an element on
// screen for its own time (the converter writes one instance a line, cut on and off on whole frames as the track
// cuts them). `lift` (keyed) moves it up, or down at the top, out of the way of something else. Sizes are at 1080p
// (1em = 1px), in a 1920 × 1080 box centred where it is placed.
// prettier-ignore
export const meta = {"preview":{"duration":3}};
export const params = {
  text: { type: 'string', default: 'Place one element.', group: 'Text', translate: true },
  size: { type: 'number', default: 40, group: 'Look' },
  edge: { type: 'string', default: 'bottom', group: 'Look' },
  lift: { type: 'number', default: 0, group: 'Look' },
};

export default () => (
  <Row
    id="plate"
    y={(t) => (edge === 'top' ? -464.4 + size('plate').h / 2 + lift : 464.4 - size('plate').h / 2 - lift)}
    paddingTop={(t) => clamp(size, 24, 72) * 0.18}
    paddingBottom={(t) => clamp(size, 24, 72) * 0.22}
    paddingX={(t) => clamp(size, 24, 72) * 0.6}
    radius={8}
    fill="rgba(0, 0, 0, 0.74)"
  >
    <Text
      id="words"
      text={text}
      font="flex"
      size={(t) => clamp(size, 24, 72)}
      weight={550}
      lineHeight={1.3}
      letterSpacing={0}
      color="light-dark({md.sys.color.surface-container-lowest}, {md.sys.color.on-surface})"
      w={(t) => 1651.2 - clamp(size, 24, 72) * 1.2}
      wrap
      balance
      hug
      align="center"
    />
  </Row>
);
