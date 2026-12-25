export default () => (
  <Group id="root">
    <Rect id="shot6-ground" duration={2.8} fill="#eeedf6" h={1080} w={1920} x={960} y={540} />
    <Group id="shot6-world">
      <Text
        id="s6-num"
        align="center"
        color="{md.sys.color.on-surface}"
        duration={2.8}
        opacity={[
          { at: 0.2, value: 0 },
          { at: 0.7, value: 1, ease: 'out(2)' },
        ]}
        size={112}
        text="Fin"
        weight={700}
        x={960}
        y={[
          { at: 0.2, value: 500 },
          { at: 0.9, value: 440, ease: 'out(3)' },
        ]}
      />
      <Text
        id="s6-name"
        align="center"
        color="{md.sys.color.on-surface}"
        duration={2.8}
        opacity={[
          { at: 0.3, value: 0 },
          { at: 0.8, value: 1, ease: 'out(2)' },
        ]}
        size={48}
        text="Six transitions, one element each"
        weight={700}
        x={960}
        y={[
          { at: 0.3, value: 680 },
          { at: 1, value: 620, ease: 'out(3)' },
        ]}
      />
      <Layer
        id="s6-dot0"
        duration={2.8}
        x={[
          { at: 0.5, value: 600 },
          { at: 1.425, value: 960, spring: { stiffness: 100, damping: 1 } },
        ]}
        y={820}
      >
        <Path id="path" d="M18 0 A18 18 0 1 1 18 36 A18 18 0 1 1 18 0 Z" fill="{md.sys.color.primary}" x={-18} y={-18} />
        <Draw id="s6-dot0-draw" in={[ref('path')]} />
        <Output id="s6-dot0-out" in={ref('s6-dot0-draw')} />
      </Layer>
      <Layer
        id="s6-dot1"
        duration={2.8}
        x={[
          { at: 0.583333, value: 690 },
          { at: 1.508333, value: 1050, spring: { stiffness: 100, damping: 1 } },
        ]}
        y={820}
      >
        <Path id="path" d="M18 0 A18 18 0 1 1 18 36 A18 18 0 1 1 18 0 Z" fill="{md.sys.color.tertiary}" x={-18} y={-18} />
        <Draw id="s6-dot1-draw" in={[ref('path')]} />
        <Output id="s6-dot1-out" in={ref('s6-dot1-draw')} />
      </Layer>
      <Layer
        id="s6-dot2"
        duration={2.8}
        x={[
          { at: 0.666667, value: 780 },
          { at: 1.591667, value: 1140, spring: { stiffness: 100, damping: 1 } },
        ]}
        y={820}
      >
        <Path id="path" d="M18 0 A18 18 0 1 1 18 36 A18 18 0 1 1 18 0 Z" fill="{md.sys.color.primary}" x={-18} y={-18} />
        <Draw id="s6-dot2-draw" in={[ref('path')]} />
        <Output id="s6-dot2-out" in={ref('s6-dot2-draw')} />
      </Layer>
      <Layer
        id="s6-dot3"
        duration={2.8}
        x={[
          { at: 0.75, value: 870 },
          { at: 1.675, value: 1230, spring: { stiffness: 100, damping: 1 } },
        ]}
        y={820}
      >
        <Path id="path" d="M18 0 A18 18 0 1 1 18 36 A18 18 0 1 1 18 0 Z" fill="{md.sys.color.tertiary}" x={-18} y={-18} />
        <Draw id="s6-dot3-draw" in={[ref('path')]} />
        <Output id="s6-dot3-out" in={ref('s6-dot3-draw')} />
      </Layer>
      <Layer
        id="s6-dot4"
        duration={2.8}
        x={[
          { at: 0.833333, value: 960 },
          { at: 1.758333, value: 1320, spring: { stiffness: 100, damping: 1 } },
        ]}
        y={820}
      >
        <Path id="path" d="M18 0 A18 18 0 1 1 18 36 A18 18 0 1 1 18 0 Z" fill="{md.sys.color.primary}" x={-18} y={-18} />
        <Draw id="s6-dot4-draw" in={[ref('path')]} />
        <Output id="s6-dot4-out" in={ref('s6-dot4-draw')} />
      </Layer>
    </Group>
  </Group>
);
