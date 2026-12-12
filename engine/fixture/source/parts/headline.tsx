// A title card that reads its own strings: the kicker shows only when given, a long or Chinese title is set
// smaller, each unit of the title rises in turn, and the accent bar breathes on a seeded wiggle.
export const params = {
  title: { type: 'string', default: 'Make it move', group: 'Text' },
  kicker: { type: 'string', default: '', group: 'Text' },
};

export default () => (
  <Column id="block" gap={token('spacing.5')}>
    <Text id="kicker" text={kicker} size={28} weight={600} color="{md.sys.color.primary}" when={!empty(kicker)} />
    <Text
      id="title"
      text={title}
      size={cjk(title) ? 72 : len(title) > 16 ? 56 : 80}
      weight={700}
      color="{md.sys.color.on-surface}"
      split="auto"
      unitOpacity={(t, u, units) => clamp((t - (u / units) * 0.6) / token('motion.duration.medium-2'), 0, 1)}
      unitY={(t, u, units) => 24 * (1 - clamp((t - (u / units) * 0.6) / token('motion.duration.medium-2'), 0, 1))}
    />
    <Rect id="bar" w={(t) => (t < 0.4 ? 0 : 240 + wiggle(1.5, 24))} h={12} radius={token('shape.corner.full')} fill="{md.sys.color.tertiary}" />
  </Column>
);
