// Converted by engine/convert.ts from examples/sample, composition "el-frame-long". Do not edit; edit the source and convert again.
import ElFrameLongLoader0 from "./el-frame-long/loader0.tsx";
import ElFrameLongCookie1 from "./el-frame-long/cookie1.tsx";
import ElFrameLongCookie5 from "./el-frame-long/cookie5.tsx";
import ElFrameLongCookie10 from "./el-frame-long/cookie10.tsx";
import ElFrameLongLoader12 from "./el-frame-long/loader12.tsx";

export default (
  <Composition
    id="el-frame-long"
    background="{md.sys.color.surface}"
    duration={7}
    fps={60}
    height={1080}
    seed="classic-blue"
    variant="tonal-spot"
    width={1920}
  >
    <ElFrameLongLoader0
      id="loader0"
      opacity={0.75}
      scale={[{at: 0.133333, value: 0}, {at: 0.733333, value: 1, ease: "outBack(1.4)"}]}
      x={150}
      y={[{at: 0, value: 170}, {at: 7, value: 102}]}
    />
    <ElFrameLongCookie1
      id="cookie1"
      opacity={[{at: 0.233333, value: 0}, {at: 0.733333, value: 1, ease: "out(2)"}]}
      scale={[{at: 0.233333, value: 0.6}, {at: 0.833333, value: 1, ease: "outBack(1.4)"}]}
      x={1780}
      y={[{at: 0, value: 150}, {at: 7, value: 82}]}
    />
    <Rect
      id="pill2"
      fill="{md.sys.color.tertiary-container}"
      h={62}
      opacity={[{at: 0.3, value: 0}, {at: 0.8, value: 1, ease: "out(2)"}]}
      radius={9999}
      rotate={[{at: 0, value: -16}, {at: 7, value: -4}]}
      scale={[{at: 0.3, value: 0.6}, {at: 0.9, value: 1, ease: "outBack(1.4)"}]}
      w={150}
      x={90}
      y={[{at: 0, value: 520}, {at: 7, value: 469}]}
    />
    <Rect
      id="dot3"
      fill="{md.sys.color.primary-container}"
      h={44}
      opacity={0.75}
      radius={9999}
      scale={[{at: 0.4, value: 0}, {at: 1, value: 1, ease: "outBack(1.4)"}]}
      w={44}
      x={1840}
      y={[{at: 0, value: 560}, {at: 7, value: 488}]}
    />
    <Rect
      id="squircle4"
      fill="{md.sys.color.secondary-container}"
      h={92}
      opacity={[{at: 0.466667, value: 0}, {at: 0.966667, value: 1, ease: "out(2)"}]}
      radius={28}
      rotate={[{at: 0, value: 0}, {at: 7, value: 80}]}
      scale={[{at: 0.466667, value: 0.6}, {at: 1.066667, value: 1, ease: "outBack(1.4)"}]}
      w={92}
      x={220}
      y={[{at: 0, value: 900}, {at: 7, value: 820}]}
    />
    <ElFrameLongCookie5
      id="cookie5"
      opacity={[{at: 0.566667, value: 0}, {at: 1.066667, value: 1, ease: "out(2)"}]}
      scale={[{at: 0.566667, value: 0.6}, {at: 1.166667, value: 1, ease: "outBack(1.4)"}]}
      x={1700}
      y={[{at: 0, value: 930}, {at: 7, value: 851}]}
    />
    <Rect
      id="pill6"
      fill="{md.sys.color.primary-container}"
      h={62}
      opacity={[{at: 0.65, value: 0}, {at: 1.15, value: 1, ease: "out(2)"}]}
      radius={9999}
      rotate={[{at: 0, value: -16}, {at: 7, value: -4}]}
      scale={[{at: 0.65, value: 0.6}, {at: 1.25, value: 1, ease: "outBack(1.4)"}]}
      w={150}
      x={420}
      y={[{at: 0, value: 90}, {at: 7, value: 44}]}
    />
    <Rect
      id="iris7"
      fill="{md.sys.color.secondary-container}"
      h={96}
      opacity={[{at: 0.716667, value: 0}, {at: 1.216667, value: 1, ease: "out(2)"}]}
      radius={[{at: 1.116667, value: 20}, {at: 1.716667, value: 48, spring: "{md.sys.motion.spring.expressive.spatial.slow}"}, {at: 3.85, value: 48}, {at: 4.45, value: 20, spring: "{md.sys.motion.spring.expressive.spatial.slow}"}]}
      scale={[{at: 0.716667, value: 0.6}, {at: 1.316667, value: 1, ease: "outBack(1.4)"}]}
      w={96}
      x={1500}
      y={[{at: 0, value: 80}, {at: 7, value: 12}]}
    />
    <Rect
      id="dot8"
      fill="{md.sys.color.tertiary-container}"
      h={34}
      opacity={0.75}
      radius={9999}
      scale={[{at: 0.816667, value: 0}, {at: 1.416667, value: 1, ease: "outBack(1.4)"}]}
      w={34}
      x={330}
      y={[{at: 0, value: 1010}, {at: 7, value: 951}]}
    />
    <Rect
      id="pill9"
      fill="{md.sys.color.primary-container}"
      h={62}
      opacity={[{at: 0.883333, value: 0}, {at: 1.383333, value: 1, ease: "out(2)"}]}
      radius={9999}
      rotate={[{at: 0, value: -16}, {at: 7, value: -4}]}
      scale={[{at: 0.883333, value: 0.6}, {at: 1.483333, value: 1, ease: "outBack(1.4)"}]}
      w={150}
      x={1560}
      y={[{at: 0, value: 1000}, {at: 7, value: 955}]}
    />
    <ElFrameLongCookie10
      id="cookie10"
      opacity={[{at: 0.983333, value: 0}, {at: 1.483333, value: 1, ease: "out(2)"}]}
      scale={[{at: 0.983333, value: 0.6}, {at: 1.583333, value: 1, ease: "outBack(1.4)"}]}
      x={60}
      y={[{at: 0, value: 300}, {at: 7, value: 226}]}
    />
    <Rect
      id="squircle11"
      fill="{md.sys.color.tertiary-container}"
      h={92}
      opacity={[{at: 1.066667, value: 0}, {at: 1.566667, value: 1, ease: "out(2)"}]}
      radius={28}
      rotate={[{at: 0, value: 0}, {at: 7, value: 80}]}
      scale={[{at: 1.066667, value: 0.6}, {at: 1.666667, value: 1, ease: "outBack(1.4)"}]}
      w={92}
      x={1880}
      y={[{at: 0, value: 380}, {at: 7, value: 302}]}
    />
    <ElFrameLongLoader12
      id="loader12"
      opacity={0.75}
      scale={[{at: 1.15, value: 0}, {at: 1.75, value: 1, ease: "outBack(1.4)"}]}
      x={1900}
      y={[{at: 0, value: 780}, {at: 7, value: 715}]}
    />
    <Rect
      id="dot13"
      fill="{md.sys.color.secondary-container}"
      h={34}
      opacity={0.75}
      radius={9999}
      scale={[{at: 1.233333, value: 0}, {at: 1.833333, value: 1, ease: "outBack(1.4)"}]}
      w={34}
      x={40}
      y={[{at: 0, value: 760}, {at: 7, value: 679}]}
    />
    <Rect
      id="card"
      fill="{md.sys.color.surface-container}"
      h={840}
      opacity={[{at: 0.15, value: 0}, {at: 0.383, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}"}]}
      radius={40}
      scale={[{at: 0.15, value: 0.85}, {at: 0.587, value: 1, spring: "{md.sys.motion.spring.expressive.spatial.default}"}, {at: 1.6, value: 1}, {at: 2.087, value: 1.04, spring: "{md.sys.motion.spring.standard.spatial.slow}"}]}
      w={1320}
      x={960}
      y={540}
    />
    <Group id="rec@clip">
      <Rect id="box" fill="#fff" h={790} off={true} radius={26} w={1264} x={960} y={540} />
      <Video
        id="rec"
        h={790}
        matte={ref("box")}
        opacity={[{at: 0.35, value: 0}, {at: 0.583, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}"}]}
        scale={[{at: 0.35, value: 0.85}, {at: 0.787, value: 1, spring: "{md.sys.motion.spring.expressive.spatial.default}"}, {at: 1.6, value: 1}, {at: 2.087, value: 1.04, spring: "{md.sys.motion.spring.standard.spatial.slow}"}]}
        src="../../../../examples/sample/media/studio-take.webm"
        start={0}
        time={(t) => 1.5 + max(0, t - 0.35)}
        w={1264}
        x={960}
        y={540}
      />
    </Group>
  </Composition>
);
