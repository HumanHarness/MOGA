// Most of the frame holds still (#2228): a blurred picture under everything, a panel of eighty shapes and a block
// of text that never move, and one dot that does. Each still part is drawn once and reused while the dot moves.
export default (
  <Composition id="steady" width={1920} height={1080} fps={30} duration={2} background="#f6f3ff">
    <Image id="ground" fit="cover" w={1920} h={1080} x={960} y={540} src="media/picture.png" blur={16} />
    <Group id="panel" x={560} y={560} opacity={0.92}>
      <Rect id="s0" x={-315} y={-245} w={52} h={52} radius={10} fill="#6750a4" stroke="#ffffff" strokeWidth={3} />
      <Ellipse id="s1" x={-245} y={-245} w={52} h={52} fill="#207664" stroke="#ffffff" strokeWidth={3} />
      <Star id="s2" x={-175} y={-245} points={5} radius={28} inner={0.5} fill="#c94f6d" stroke="#ffffff" strokeWidth={3} />
      <Polygon id="s3" x={-105} y={-245} sides={6} radius={28} fill="#4d5d8f" stroke="#ffffff" strokeWidth={3} />
      <Rect id="s4" x={-35} y={-245} w={52} h={52} radius={10} fill="#f5c26b" stroke="#ffffff" strokeWidth={3} />
      <Ellipse id="s5" x={35} y={-245} w={52} h={52} fill="#6750a4" stroke="#ffffff" strokeWidth={3} />
      <Star id="s6" x={105} y={-245} points={5} radius={28} inner={0.5} fill="#207664" stroke="#ffffff" strokeWidth={3} />
      <Polygon id="s7" x={175} y={-245} sides={6} radius={28} fill="#c94f6d" stroke="#ffffff" strokeWidth={3} />
      <Rect id="s8" x={245} y={-245} w={52} h={52} radius={10} fill="#4d5d8f" stroke="#ffffff" strokeWidth={3} />
      <Ellipse id="s9" x={315} y={-245} w={52} h={52} fill="#f5c26b" stroke="#ffffff" strokeWidth={3} />
      <Star id="s10" x={-315} y={-175} points={5} radius={28} inner={0.5} fill="#6750a4" stroke="#ffffff" strokeWidth={3} />
      <Polygon id="s11" x={-245} y={-175} sides={6} radius={28} fill="#207664" stroke="#ffffff" strokeWidth={3} />
      <Rect id="s12" x={-175} y={-175} w={52} h={52} radius={10} fill="#c94f6d" stroke="#ffffff" strokeWidth={3} />
      <Ellipse id="s13" x={-105} y={-175} w={52} h={52} fill="#4d5d8f" stroke="#ffffff" strokeWidth={3} />
      <Star id="s14" x={-35} y={-175} points={5} radius={28} inner={0.5} fill="#f5c26b" stroke="#ffffff" strokeWidth={3} />
      <Polygon id="s15" x={35} y={-175} sides={6} radius={28} fill="#6750a4" stroke="#ffffff" strokeWidth={3} />
      <Rect id="s16" x={105} y={-175} w={52} h={52} radius={10} fill="#207664" stroke="#ffffff" strokeWidth={3} />
      <Ellipse id="s17" x={175} y={-175} w={52} h={52} fill="#c94f6d" stroke="#ffffff" strokeWidth={3} />
      <Star id="s18" x={245} y={-175} points={5} radius={28} inner={0.5} fill="#4d5d8f" stroke="#ffffff" strokeWidth={3} />
      <Polygon id="s19" x={315} y={-175} sides={6} radius={28} fill="#f5c26b" stroke="#ffffff" strokeWidth={3} />
      <Rect id="s20" x={-315} y={-105} w={52} h={52} radius={10} fill="#6750a4" stroke="#ffffff" strokeWidth={3} />
      <Ellipse id="s21" x={-245} y={-105} w={52} h={52} fill="#207664" stroke="#ffffff" strokeWidth={3} />
      <Star id="s22" x={-175} y={-105} points={5} radius={28} inner={0.5} fill="#c94f6d" stroke="#ffffff" strokeWidth={3} />
      <Polygon id="s23" x={-105} y={-105} sides={6} radius={28} fill="#4d5d8f" stroke="#ffffff" strokeWidth={3} />
      <Rect id="s24" x={-35} y={-105} w={52} h={52} radius={10} fill="#f5c26b" stroke="#ffffff" strokeWidth={3} />
      <Ellipse id="s25" x={35} y={-105} w={52} h={52} fill="#6750a4" stroke="#ffffff" strokeWidth={3} />
      <Star id="s26" x={105} y={-105} points={5} radius={28} inner={0.5} fill="#207664" stroke="#ffffff" strokeWidth={3} />
      <Polygon id="s27" x={175} y={-105} sides={6} radius={28} fill="#c94f6d" stroke="#ffffff" strokeWidth={3} />
      <Rect id="s28" x={245} y={-105} w={52} h={52} radius={10} fill="#4d5d8f" stroke="#ffffff" strokeWidth={3} />
      <Ellipse id="s29" x={315} y={-105} w={52} h={52} fill="#f5c26b" stroke="#ffffff" strokeWidth={3} />
      <Star id="s30" x={-315} y={-35} points={5} radius={28} inner={0.5} fill="#6750a4" stroke="#ffffff" strokeWidth={3} />
      <Polygon id="s31" x={-245} y={-35} sides={6} radius={28} fill="#207664" stroke="#ffffff" strokeWidth={3} />
      <Rect id="s32" x={-175} y={-35} w={52} h={52} radius={10} fill="#c94f6d" stroke="#ffffff" strokeWidth={3} />
      <Ellipse id="s33" x={-105} y={-35} w={52} h={52} fill="#4d5d8f" stroke="#ffffff" strokeWidth={3} />
      <Star id="s34" x={-35} y={-35} points={5} radius={28} inner={0.5} fill="#f5c26b" stroke="#ffffff" strokeWidth={3} />
      <Polygon id="s35" x={35} y={-35} sides={6} radius={28} fill="#6750a4" stroke="#ffffff" strokeWidth={3} />
      <Rect id="s36" x={105} y={-35} w={52} h={52} radius={10} fill="#207664" stroke="#ffffff" strokeWidth={3} />
      <Ellipse id="s37" x={175} y={-35} w={52} h={52} fill="#c94f6d" stroke="#ffffff" strokeWidth={3} />
      <Star id="s38" x={245} y={-35} points={5} radius={28} inner={0.5} fill="#4d5d8f" stroke="#ffffff" strokeWidth={3} />
      <Polygon id="s39" x={315} y={-35} sides={6} radius={28} fill="#f5c26b" stroke="#ffffff" strokeWidth={3} />
      <Rect id="s40" x={-315} y={35} w={52} h={52} radius={10} fill="#6750a4" stroke="#ffffff" strokeWidth={3} />
      <Ellipse id="s41" x={-245} y={35} w={52} h={52} fill="#207664" stroke="#ffffff" strokeWidth={3} />
      <Star id="s42" x={-175} y={35} points={5} radius={28} inner={0.5} fill="#c94f6d" stroke="#ffffff" strokeWidth={3} />
      <Polygon id="s43" x={-105} y={35} sides={6} radius={28} fill="#4d5d8f" stroke="#ffffff" strokeWidth={3} />
      <Rect id="s44" x={-35} y={35} w={52} h={52} radius={10} fill="#f5c26b" stroke="#ffffff" strokeWidth={3} />
      <Ellipse id="s45" x={35} y={35} w={52} h={52} fill="#6750a4" stroke="#ffffff" strokeWidth={3} />
      <Star id="s46" x={105} y={35} points={5} radius={28} inner={0.5} fill="#207664" stroke="#ffffff" strokeWidth={3} />
      <Polygon id="s47" x={175} y={35} sides={6} radius={28} fill="#c94f6d" stroke="#ffffff" strokeWidth={3} />
      <Rect id="s48" x={245} y={35} w={52} h={52} radius={10} fill="#4d5d8f" stroke="#ffffff" strokeWidth={3} />
      <Ellipse id="s49" x={315} y={35} w={52} h={52} fill="#f5c26b" stroke="#ffffff" strokeWidth={3} />
      <Star id="s50" x={-315} y={105} points={5} radius={28} inner={0.5} fill="#6750a4" stroke="#ffffff" strokeWidth={3} />
      <Polygon id="s51" x={-245} y={105} sides={6} radius={28} fill="#207664" stroke="#ffffff" strokeWidth={3} />
      <Rect id="s52" x={-175} y={105} w={52} h={52} radius={10} fill="#c94f6d" stroke="#ffffff" strokeWidth={3} />
      <Ellipse id="s53" x={-105} y={105} w={52} h={52} fill="#4d5d8f" stroke="#ffffff" strokeWidth={3} />
      <Star id="s54" x={-35} y={105} points={5} radius={28} inner={0.5} fill="#f5c26b" stroke="#ffffff" strokeWidth={3} />
      <Polygon id="s55" x={35} y={105} sides={6} radius={28} fill="#6750a4" stroke="#ffffff" strokeWidth={3} />
      <Rect id="s56" x={105} y={105} w={52} h={52} radius={10} fill="#207664" stroke="#ffffff" strokeWidth={3} />
      <Ellipse id="s57" x={175} y={105} w={52} h={52} fill="#c94f6d" stroke="#ffffff" strokeWidth={3} />
      <Star id="s58" x={245} y={105} points={5} radius={28} inner={0.5} fill="#4d5d8f" stroke="#ffffff" strokeWidth={3} />
      <Polygon id="s59" x={315} y={105} sides={6} radius={28} fill="#f5c26b" stroke="#ffffff" strokeWidth={3} />
      <Rect id="s60" x={-315} y={175} w={52} h={52} radius={10} fill="#6750a4" stroke="#ffffff" strokeWidth={3} />
      <Ellipse id="s61" x={-245} y={175} w={52} h={52} fill="#207664" stroke="#ffffff" strokeWidth={3} />
      <Star id="s62" x={-175} y={175} points={5} radius={28} inner={0.5} fill="#c94f6d" stroke="#ffffff" strokeWidth={3} />
      <Polygon id="s63" x={-105} y={175} sides={6} radius={28} fill="#4d5d8f" stroke="#ffffff" strokeWidth={3} />
      <Rect id="s64" x={-35} y={175} w={52} h={52} radius={10} fill="#f5c26b" stroke="#ffffff" strokeWidth={3} />
      <Ellipse id="s65" x={35} y={175} w={52} h={52} fill="#6750a4" stroke="#ffffff" strokeWidth={3} />
      <Star id="s66" x={105} y={175} points={5} radius={28} inner={0.5} fill="#207664" stroke="#ffffff" strokeWidth={3} />
      <Polygon id="s67" x={175} y={175} sides={6} radius={28} fill="#c94f6d" stroke="#ffffff" strokeWidth={3} />
      <Rect id="s68" x={245} y={175} w={52} h={52} radius={10} fill="#4d5d8f" stroke="#ffffff" strokeWidth={3} />
      <Ellipse id="s69" x={315} y={175} w={52} h={52} fill="#f5c26b" stroke="#ffffff" strokeWidth={3} />
      <Star id="s70" x={-315} y={245} points={5} radius={28} inner={0.5} fill="#6750a4" stroke="#ffffff" strokeWidth={3} />
      <Polygon id="s71" x={-245} y={245} sides={6} radius={28} fill="#207664" stroke="#ffffff" strokeWidth={3} />
      <Rect id="s72" x={-175} y={245} w={52} h={52} radius={10} fill="#c94f6d" stroke="#ffffff" strokeWidth={3} />
      <Ellipse id="s73" x={-105} y={245} w={52} h={52} fill="#4d5d8f" stroke="#ffffff" strokeWidth={3} />
      <Star id="s74" x={-35} y={245} points={5} radius={28} inner={0.5} fill="#f5c26b" stroke="#ffffff" strokeWidth={3} />
      <Polygon id="s75" x={35} y={245} sides={6} radius={28} fill="#6750a4" stroke="#ffffff" strokeWidth={3} />
      <Rect id="s76" x={105} y={245} w={52} h={52} radius={10} fill="#207664" stroke="#ffffff" strokeWidth={3} />
      <Ellipse id="s77" x={175} y={245} w={52} h={52} fill="#c94f6d" stroke="#ffffff" strokeWidth={3} />
      <Star id="s78" x={245} y={245} points={5} radius={28} inner={0.5} fill="#4d5d8f" stroke="#ffffff" strokeWidth={3} />
      <Polygon id="s79" x={315} y={245} sides={6} radius={28} fill="#f5c26b" stroke="#ffffff" strokeWidth={3} />
    </Group>
    <Text
      id="copy"
      x={1400}
      y={420}
      size={44}
      weight={600}
      color="#1d1b20"
      text={'每一帧都在 GPU 上画\nA block of text that holds\nthrough the whole shot\n不动的部分只画一次'}
    />
    <Ellipse id="dot" x={(t) => 1100 + 300 * t} y={860} w={90} h={90} fill="#e8453c" />
  </Composition>
);
