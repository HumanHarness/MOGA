export default () => (
  <Group id="root">
    <Rect id="shot9-ground" duration={2.4} fill="#e9cdfd" h={1080} w={1920} x={960} y={540} />
    <Group id="shot9-world">
      <Text
        id="g9-num"
        align="center"
        color="{md.sys.color.on-tertiary-container}"
        duration={2.4}
        opacity={[
          { at: 0.6, value: 0 },
          { at: 1.1, value: 1, ease: 'out(2)' },
        ]}
        size={112}
        text="Fin"
        weight={700}
        x={960}
        y={[
          { at: 0.6, value: 500 },
          { at: 1.3, value: 440, ease: 'out(3)' },
        ]}
      />
      <Text
        id="g9-name"
        align="center"
        color="{md.sys.color.on-tertiary-container}"
        duration={2.4}
        opacity={[
          { at: 0.7, value: 0 },
          { at: 1.2, value: 1, ease: 'out(2)' },
        ]}
        size={48}
        text="Nine slide-show transitions"
        weight={700}
        x={960}
        y={[
          { at: 0.7, value: 680 },
          { at: 1.4, value: 620, ease: 'out(3)' },
        ]}
      />
      <Layer id="g9-dot0" duration={2.4} x={780} y={820}>
        <Path id="path" d="M18 0 A18 18 0 1 1 18 36 A18 18 0 1 1 18 0 Z" fill="{md.sys.color.primary}" x={-18} y={-18} />
        <Draw id="g9-dot0-draw" in={[ref('path')]} />
        <Output id="g9-dot0-out" in={ref('g9-dot0-draw')} />
      </Layer>
      <Layer id="g9-dot1" duration={2.4} x={870} y={820}>
        <Path id="path" d="M18 0 A18 18 0 1 1 18 36 A18 18 0 1 1 18 0 Z" fill="{md.sys.color.tertiary}" x={-18} y={-18} />
        <Draw id="g9-dot1-draw" in={[ref('path')]} />
        <Output id="g9-dot1-out" in={ref('g9-dot1-draw')} />
      </Layer>
      <Layer id="g9-dot2" duration={2.4} x={960} y={820}>
        <Path id="path" d="M18 0 A18 18 0 1 1 18 36 A18 18 0 1 1 18 0 Z" fill="{md.sys.color.primary}" x={-18} y={-18} />
        <Draw id="g9-dot2-draw" in={[ref('path')]} />
        <Output id="g9-dot2-out" in={ref('g9-dot2-draw')} />
      </Layer>
      <Layer id="g9-dot3" duration={2.4} x={1050} y={820}>
        <Path id="path" d="M18 0 A18 18 0 1 1 18 36 A18 18 0 1 1 18 0 Z" fill="{md.sys.color.tertiary}" x={-18} y={-18} />
        <Draw id="g9-dot3-draw" in={[ref('path')]} />
        <Output id="g9-dot3-out" in={ref('g9-dot3-draw')} />
      </Layer>
      <Layer id="g9-dot4" duration={2.4} x={1140} y={820}>
        <Path id="path" d="M18 0 A18 18 0 1 1 18 36 A18 18 0 1 1 18 0 Z" fill="{md.sys.color.primary}" x={-18} y={-18} />
        <Draw id="g9-dot4-draw" in={[ref('path')]} />
        <Output id="g9-dot4-out" in={ref('g9-dot4-draw')} />
      </Layer>
    </Group>
  </Group>
);
