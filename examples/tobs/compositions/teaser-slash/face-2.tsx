export default () => (
  <Group id="root">
    <Rect
      id="row0"
      duration={3.7333}
      fill="rgba(238, 237, 246, 1)"
      h={72}
      radiusBottomLeft={4}
      radiusBottomRight={4}
      radiusTopLeft={20}
      radiusTopRight={20}
      w={520}
      y={-111}
    />
    <Rect id="tile0" duration={3.7333} fill="rgba(176, 191, 244, 1)" h={40} radius={20} w={40} x={-224} y={-111} />
    <Layer id="icon0" duration={3.7333} scale={0.8333} x={-234} y={-121}>
      <Path id="p0" d="M12 19h8" stroke="rgba(43, 59, 102, 1)" strokeWidth={2} />
      <Path id="p1" d="m4 17 6-6-6-6" stroke="rgba(43, 59, 102, 1)" strokeWidth={2} />
      <Draw id="icon0-draw" in={[ref('p0'), ref('p1')]} />
      <Output id="icon0-out" in={ref('icon0-draw')} />
    </Layer>
    <Text
      id="head0"
      color="rgba(48, 50, 59, 1)"
      duration={3.7333}
      font="flex"
      lineHeight={1.5}
      size={16}
      text="/new"
      weight={400}
      x={(t) => 72 + size('head0').w / 2 - 260}
      y={-121}
    />
    <Text
      id="sub0"
      color="rgba(93, 95, 104, 1)"
      duration={3.7333}
      font="flex"
      lineHeight={1.4286}
      size={14}
      text="新开一个对话"
      weight={400}
      x={(t) => 72 + size('sub0').w / 2 - 260}
      y={-99}
    />
    <Rect
      id="row1"
      duration={3.7333}
      fill="rgba(238, 237, 246, 1)"
      h={72}
      radiusBottomLeft={4}
      radiusBottomRight={4}
      radiusTopLeft={4}
      radiusTopRight={4}
      w={520}
      y={-37}
    />
    <Rect id="tile1" duration={3.7333} fill="rgba(176, 191, 244, 1)" h={40} radius={20} w={40} x={-224} y={-37} />
    <Layer id="icon1" duration={3.7333} scale={0.8333} x={-234} y={-47}>
      <Path id="p0" d="M4 2H20A2 2 0 0 1 22 4V8A2 2 0 0 1 20 10H4A2 2 0 0 1 2 8V4A2 2 0 0 1 4 2Z" stroke="rgba(43, 59, 102, 1)" strokeWidth={2} />
      <Path id="p1" d="M4 14H20A2 2 0 0 1 22 16V20A2 2 0 0 1 20 22H4A2 2 0 0 1 2 20V16A2 2 0 0 1 4 14Z" stroke="rgba(43, 59, 102, 1)" strokeWidth={2} />
      <Path id="p2" d="M6 6L6.01 6" stroke="rgba(43, 59, 102, 1)" strokeWidth={2} />
      <Path id="p3" d="M6 18L6.01 18" stroke="rgba(43, 59, 102, 1)" strokeWidth={2} />
      <Draw id="icon1-draw" in={[ref('p0'), ref('p1'), ref('p2'), ref('p3')]} />
      <Output id="icon1-out" in={ref('icon1-draw')} />
    </Layer>
    <Text
      id="head1"
      color="rgba(48, 50, 59, 1)"
      duration={3.7333}
      font="flex"
      lineHeight={1.5}
      size={16}
      text="周报"
      weight={400}
      x={(t) => 72 + size('head1').w / 2 - 260}
      y={-47}
    />
    <Text
      id="sub1"
      color="rgba(93, 95, 104, 1)"
      duration={3.7333}
      font="flex"
      lineHeight={1.4286}
      size={14}
      text="Host Skill · 汇总本周进展"
      weight={400}
      x={(t) => 72 + size('sub1').w / 2 - 260}
      y={-25}
    />
    <Rect
      id="row2"
      duration={3.7333}
      fill="rgba(221, 225, 249, 1)"
      h={72}
      radiusBottomLeft={28}
      radiusBottomRight={28}
      radiusTopLeft={28}
      radiusTopRight={28}
      w={520}
      y={37}
    />
    <Rect id="tile2" duration={3.7333} fill="rgba(78, 94, 140, 1)" h={40} radius={12} w={40} x={-224} y={37} />
    <Layer id="icon2" duration={3.7333} scale={0.8333} x={-234} y={27}>
      <Path id="p0" d="M12 8V4H8" stroke="rgba(249, 248, 255, 1)" strokeWidth={2} />
      <Path id="p1" d="M6 8H18A2 2 0 0 1 20 10V18A2 2 0 0 1 18 20H6A2 2 0 0 1 4 18V10A2 2 0 0 1 6 8Z" stroke="rgba(249, 248, 255, 1)" strokeWidth={2} />
      <Path id="p2" d="M2 14h2" stroke="rgba(249, 248, 255, 1)" strokeWidth={2} />
      <Path id="p3" d="M20 14h2" stroke="rgba(249, 248, 255, 1)" strokeWidth={2} />
      <Path id="p4" d="M15 13v2" stroke="rgba(249, 248, 255, 1)" strokeWidth={2} />
      <Path id="p5" d="M9 13v2" stroke="rgba(249, 248, 255, 1)" strokeWidth={2} />
      <Draw id="icon2-draw" in={[ref('p0'), ref('p1'), ref('p2'), ref('p3'), ref('p4'), ref('p5')]} />
      <Output id="icon2-out" in={ref('icon2-draw')} />
    </Layer>
    <Text
      id="head2"
      color="rgba(48, 50, 59, 1)"
      duration={3.7333}
      font="flex"
      lineHeight={1.5}
      size={16}
      text="代码审查"
      weight={400}
      x={(t) => 72 + size('head2').w / 2 - 260}
      y={27}
    />
    <Text
      id="sub2"
      color="rgba(93, 95, 104, 1)"
      duration={3.7333}
      font="flex"
      lineHeight={1.4286}
      size={14}
      text="托布的 Skill · 按团队规范审 PR"
      weight={400}
      x={(t) => 72 + size('sub2').w / 2 - 260}
      y={49}
    />
    <Rect
      id="row3"
      duration={3.7333}
      fill="rgba(238, 237, 246, 1)"
      h={72}
      radiusBottomLeft={20}
      radiusBottomRight={20}
      radiusTopLeft={4}
      radiusTopRight={4}
      w={520}
      y={111}
    />
    <Rect id="tile3" duration={3.7333} fill="rgba(176, 191, 244, 1)" h={40} radius={20} w={40} x={-224} y={111} />
    <Layer id="icon3" duration={3.7333} scale={0.8333} x={-234} y={101}>
      <Path
        id="p0"
        d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"
        stroke="rgba(43, 59, 102, 1)"
        strokeWidth={2}
      />
      <Draw id="icon3-draw" in={[ref('p0')]} />
      <Output id="icon3-out" in={ref('icon3-draw')} />
    </Layer>
    <Text
      id="head3"
      color="rgba(48, 50, 59, 1)"
      duration={3.7333}
      font="flex"
      lineHeight={1.5}
      size={16}
      text="发版清单"
      weight={400}
      x={(t) => 72 + size('head3').w / 2 - 260}
      y={101}
    />
    <Text
      id="sub3"
      color="rgba(93, 95, 104, 1)"
      duration={3.7333}
      font="flex"
      lineHeight={1.4286}
      size={14}
      text="项目 docs · 发布前逐项检查"
      weight={400}
      x={(t) => 72 + size('sub3').w / 2 - 260}
      y={123}
    />
  </Group>
);
