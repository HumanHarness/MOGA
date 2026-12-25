export default (
  // Most of the frame holds still (#2228): a blurred picture under everything, a panel of eighty shapes and a block
  // of text that never move, and one dot that does. Each still part is drawn once and reused while the dot moves.
  <Composition id="steady" background="#f6f3ff" duration={2} fps={30} height={1080} width={1920}>
    <Image id="ground" blur={16} fit="cover" h={1080} src="media/picture.png" w={1920} x={960} y={540} />
    <Layer id="panel" opacity={0.92} x={560} y={560}>
      <Rect id="s0" fill="#6750a4" h={52} radius={10} stroke="#ffffff" strokeWidth={3} w={52} x={-315} y={-245} />
      <Ellipse id="s1" fill="#207664" h={52} stroke="#ffffff" strokeWidth={3} w={52} x={-245} y={-245} />
      <Star id="s2" fill="#c94f6d" inner={0.5} points={5} radius={28} stroke="#ffffff" strokeWidth={3} x={-175} y={-245} />
      <Polygon id="s3" fill="#4d5d8f" radius={28} sides={6} stroke="#ffffff" strokeWidth={3} x={-105} y={-245} />
      <Rect id="s4" fill="#f5c26b" h={52} radius={10} stroke="#ffffff" strokeWidth={3} w={52} x={-35} y={-245} />
      <Ellipse id="s5" fill="#6750a4" h={52} stroke="#ffffff" strokeWidth={3} w={52} x={35} y={-245} />
      <Star id="s6" fill="#207664" inner={0.5} points={5} radius={28} stroke="#ffffff" strokeWidth={3} x={105} y={-245} />
      <Polygon id="s7" fill="#c94f6d" radius={28} sides={6} stroke="#ffffff" strokeWidth={3} x={175} y={-245} />
      <Rect id="s8" fill="#4d5d8f" h={52} radius={10} stroke="#ffffff" strokeWidth={3} w={52} x={245} y={-245} />
      <Ellipse id="s9" fill="#f5c26b" h={52} stroke="#ffffff" strokeWidth={3} w={52} x={315} y={-245} />
      <Star id="s10" fill="#6750a4" inner={0.5} points={5} radius={28} stroke="#ffffff" strokeWidth={3} x={-315} y={-175} />
      <Polygon id="s11" fill="#207664" radius={28} sides={6} stroke="#ffffff" strokeWidth={3} x={-245} y={-175} />
      <Rect id="s12" fill="#c94f6d" h={52} radius={10} stroke="#ffffff" strokeWidth={3} w={52} x={-175} y={-175} />
      <Ellipse id="s13" fill="#4d5d8f" h={52} stroke="#ffffff" strokeWidth={3} w={52} x={-105} y={-175} />
      <Star id="s14" fill="#f5c26b" inner={0.5} points={5} radius={28} stroke="#ffffff" strokeWidth={3} x={-35} y={-175} />
      <Polygon id="s15" fill="#6750a4" radius={28} sides={6} stroke="#ffffff" strokeWidth={3} x={35} y={-175} />
      <Rect id="s16" fill="#207664" h={52} radius={10} stroke="#ffffff" strokeWidth={3} w={52} x={105} y={-175} />
      <Ellipse id="s17" fill="#c94f6d" h={52} stroke="#ffffff" strokeWidth={3} w={52} x={175} y={-175} />
      <Star id="s18" fill="#4d5d8f" inner={0.5} points={5} radius={28} stroke="#ffffff" strokeWidth={3} x={245} y={-175} />
      <Polygon id="s19" fill="#f5c26b" radius={28} sides={6} stroke="#ffffff" strokeWidth={3} x={315} y={-175} />
      <Rect id="s20" fill="#6750a4" h={52} radius={10} stroke="#ffffff" strokeWidth={3} w={52} x={-315} y={-105} />
      <Ellipse id="s21" fill="#207664" h={52} stroke="#ffffff" strokeWidth={3} w={52} x={-245} y={-105} />
      <Star id="s22" fill="#c94f6d" inner={0.5} points={5} radius={28} stroke="#ffffff" strokeWidth={3} x={-175} y={-105} />
      <Polygon id="s23" fill="#4d5d8f" radius={28} sides={6} stroke="#ffffff" strokeWidth={3} x={-105} y={-105} />
      <Rect id="s24" fill="#f5c26b" h={52} radius={10} stroke="#ffffff" strokeWidth={3} w={52} x={-35} y={-105} />
      <Ellipse id="s25" fill="#6750a4" h={52} stroke="#ffffff" strokeWidth={3} w={52} x={35} y={-105} />
      <Star id="s26" fill="#207664" inner={0.5} points={5} radius={28} stroke="#ffffff" strokeWidth={3} x={105} y={-105} />
      <Polygon id="s27" fill="#c94f6d" radius={28} sides={6} stroke="#ffffff" strokeWidth={3} x={175} y={-105} />
      <Rect id="s28" fill="#4d5d8f" h={52} radius={10} stroke="#ffffff" strokeWidth={3} w={52} x={245} y={-105} />
      <Ellipse id="s29" fill="#f5c26b" h={52} stroke="#ffffff" strokeWidth={3} w={52} x={315} y={-105} />
      <Star id="s30" fill="#6750a4" inner={0.5} points={5} radius={28} stroke="#ffffff" strokeWidth={3} x={-315} y={-35} />
      <Polygon id="s31" fill="#207664" radius={28} sides={6} stroke="#ffffff" strokeWidth={3} x={-245} y={-35} />
      <Rect id="s32" fill="#c94f6d" h={52} radius={10} stroke="#ffffff" strokeWidth={3} w={52} x={-175} y={-35} />
      <Ellipse id="s33" fill="#4d5d8f" h={52} stroke="#ffffff" strokeWidth={3} w={52} x={-105} y={-35} />
      <Star id="s34" fill="#f5c26b" inner={0.5} points={5} radius={28} stroke="#ffffff" strokeWidth={3} x={-35} y={-35} />
      <Polygon id="s35" fill="#6750a4" radius={28} sides={6} stroke="#ffffff" strokeWidth={3} x={35} y={-35} />
      <Rect id="s36" fill="#207664" h={52} radius={10} stroke="#ffffff" strokeWidth={3} w={52} x={105} y={-35} />
      <Ellipse id="s37" fill="#c94f6d" h={52} stroke="#ffffff" strokeWidth={3} w={52} x={175} y={-35} />
      <Star id="s38" fill="#4d5d8f" inner={0.5} points={5} radius={28} stroke="#ffffff" strokeWidth={3} x={245} y={-35} />
      <Polygon id="s39" fill="#f5c26b" radius={28} sides={6} stroke="#ffffff" strokeWidth={3} x={315} y={-35} />
      <Rect id="s40" fill="#6750a4" h={52} radius={10} stroke="#ffffff" strokeWidth={3} w={52} x={-315} y={35} />
      <Ellipse id="s41" fill="#207664" h={52} stroke="#ffffff" strokeWidth={3} w={52} x={-245} y={35} />
      <Star id="s42" fill="#c94f6d" inner={0.5} points={5} radius={28} stroke="#ffffff" strokeWidth={3} x={-175} y={35} />
      <Polygon id="s43" fill="#4d5d8f" radius={28} sides={6} stroke="#ffffff" strokeWidth={3} x={-105} y={35} />
      <Rect id="s44" fill="#f5c26b" h={52} radius={10} stroke="#ffffff" strokeWidth={3} w={52} x={-35} y={35} />
      <Ellipse id="s45" fill="#6750a4" h={52} stroke="#ffffff" strokeWidth={3} w={52} x={35} y={35} />
      <Star id="s46" fill="#207664" inner={0.5} points={5} radius={28} stroke="#ffffff" strokeWidth={3} x={105} y={35} />
      <Polygon id="s47" fill="#c94f6d" radius={28} sides={6} stroke="#ffffff" strokeWidth={3} x={175} y={35} />
      <Rect id="s48" fill="#4d5d8f" h={52} radius={10} stroke="#ffffff" strokeWidth={3} w={52} x={245} y={35} />
      <Ellipse id="s49" fill="#f5c26b" h={52} stroke="#ffffff" strokeWidth={3} w={52} x={315} y={35} />
      <Star id="s50" fill="#6750a4" inner={0.5} points={5} radius={28} stroke="#ffffff" strokeWidth={3} x={-315} y={105} />
      <Polygon id="s51" fill="#207664" radius={28} sides={6} stroke="#ffffff" strokeWidth={3} x={-245} y={105} />
      <Rect id="s52" fill="#c94f6d" h={52} radius={10} stroke="#ffffff" strokeWidth={3} w={52} x={-175} y={105} />
      <Ellipse id="s53" fill="#4d5d8f" h={52} stroke="#ffffff" strokeWidth={3} w={52} x={-105} y={105} />
      <Star id="s54" fill="#f5c26b" inner={0.5} points={5} radius={28} stroke="#ffffff" strokeWidth={3} x={-35} y={105} />
      <Polygon id="s55" fill="#6750a4" radius={28} sides={6} stroke="#ffffff" strokeWidth={3} x={35} y={105} />
      <Rect id="s56" fill="#207664" h={52} radius={10} stroke="#ffffff" strokeWidth={3} w={52} x={105} y={105} />
      <Ellipse id="s57" fill="#c94f6d" h={52} stroke="#ffffff" strokeWidth={3} w={52} x={175} y={105} />
      <Star id="s58" fill="#4d5d8f" inner={0.5} points={5} radius={28} stroke="#ffffff" strokeWidth={3} x={245} y={105} />
      <Polygon id="s59" fill="#f5c26b" radius={28} sides={6} stroke="#ffffff" strokeWidth={3} x={315} y={105} />
      <Rect id="s60" fill="#6750a4" h={52} radius={10} stroke="#ffffff" strokeWidth={3} w={52} x={-315} y={175} />
      <Ellipse id="s61" fill="#207664" h={52} stroke="#ffffff" strokeWidth={3} w={52} x={-245} y={175} />
      <Star id="s62" fill="#c94f6d" inner={0.5} points={5} radius={28} stroke="#ffffff" strokeWidth={3} x={-175} y={175} />
      <Polygon id="s63" fill="#4d5d8f" radius={28} sides={6} stroke="#ffffff" strokeWidth={3} x={-105} y={175} />
      <Rect id="s64" fill="#f5c26b" h={52} radius={10} stroke="#ffffff" strokeWidth={3} w={52} x={-35} y={175} />
      <Ellipse id="s65" fill="#6750a4" h={52} stroke="#ffffff" strokeWidth={3} w={52} x={35} y={175} />
      <Star id="s66" fill="#207664" inner={0.5} points={5} radius={28} stroke="#ffffff" strokeWidth={3} x={105} y={175} />
      <Polygon id="s67" fill="#c94f6d" radius={28} sides={6} stroke="#ffffff" strokeWidth={3} x={175} y={175} />
      <Rect id="s68" fill="#4d5d8f" h={52} radius={10} stroke="#ffffff" strokeWidth={3} w={52} x={245} y={175} />
      <Ellipse id="s69" fill="#f5c26b" h={52} stroke="#ffffff" strokeWidth={3} w={52} x={315} y={175} />
      <Star id="s70" fill="#6750a4" inner={0.5} points={5} radius={28} stroke="#ffffff" strokeWidth={3} x={-315} y={245} />
      <Polygon id="s71" fill="#207664" radius={28} sides={6} stroke="#ffffff" strokeWidth={3} x={-245} y={245} />
      <Rect id="s72" fill="#c94f6d" h={52} radius={10} stroke="#ffffff" strokeWidth={3} w={52} x={-175} y={245} />
      <Ellipse id="s73" fill="#4d5d8f" h={52} stroke="#ffffff" strokeWidth={3} w={52} x={-105} y={245} />
      <Star id="s74" fill="#f5c26b" inner={0.5} points={5} radius={28} stroke="#ffffff" strokeWidth={3} x={-35} y={245} />
      <Polygon id="s75" fill="#6750a4" radius={28} sides={6} stroke="#ffffff" strokeWidth={3} x={35} y={245} />
      <Rect id="s76" fill="#207664" h={52} radius={10} stroke="#ffffff" strokeWidth={3} w={52} x={105} y={245} />
      <Ellipse id="s77" fill="#c94f6d" h={52} stroke="#ffffff" strokeWidth={3} w={52} x={175} y={245} />
      <Star id="s78" fill="#4d5d8f" inner={0.5} points={5} radius={28} stroke="#ffffff" strokeWidth={3} x={245} y={245} />
      <Polygon id="s79" fill="#f5c26b" radius={28} sides={6} stroke="#ffffff" strokeWidth={3} x={315} y={245} />
      <Draw
        id="draw"
        in={[
          ref('s0'),
          ref('s1'),
          ref('s2'),
          ref('s3'),
          ref('s4'),
          ref('s5'),
          ref('s6'),
          ref('s7'),
          ref('s8'),
          ref('s9'),
          ref('s10'),
          ref('s11'),
          ref('s12'),
          ref('s13'),
          ref('s14'),
          ref('s15'),
          ref('s16'),
          ref('s17'),
          ref('s18'),
          ref('s19'),
          ref('s20'),
          ref('s21'),
          ref('s22'),
          ref('s23'),
          ref('s24'),
          ref('s25'),
          ref('s26'),
          ref('s27'),
          ref('s28'),
          ref('s29'),
          ref('s30'),
          ref('s31'),
          ref('s32'),
          ref('s33'),
          ref('s34'),
          ref('s35'),
          ref('s36'),
          ref('s37'),
          ref('s38'),
          ref('s39'),
          ref('s40'),
          ref('s41'),
          ref('s42'),
          ref('s43'),
          ref('s44'),
          ref('s45'),
          ref('s46'),
          ref('s47'),
          ref('s48'),
          ref('s49'),
          ref('s50'),
          ref('s51'),
          ref('s52'),
          ref('s53'),
          ref('s54'),
          ref('s55'),
          ref('s56'),
          ref('s57'),
          ref('s58'),
          ref('s59'),
          ref('s60'),
          ref('s61'),
          ref('s62'),
          ref('s63'),
          ref('s64'),
          ref('s65'),
          ref('s66'),
          ref('s67'),
          ref('s68'),
          ref('s69'),
          ref('s70'),
          ref('s71'),
          ref('s72'),
          ref('s73'),
          ref('s74'),
          ref('s75'),
          ref('s76'),
          ref('s77'),
          ref('s78'),
          ref('s79'),
        ]}
      />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Text
      id="copy"
      color="#1d1b20"
      size={44}
      text={'每一帧都在 GPU 上画\nA block of text that holds\nthrough the whole shot\n不动的部分只画一次'}
      weight={600}
      x={1400}
      y={420}
    />
    <Ellipse id="dot" fill="#e8453c" h={90} w={90} x={(t) => 1100 + 300 * t} y={860} />
  </Composition>
);
