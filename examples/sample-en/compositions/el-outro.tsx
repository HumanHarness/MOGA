import Circle from "@moga/m3e/circle.tsx";
import SoftBurst from "@moga/m3e/soft-burst.tsx";
import ElOutroFit from "./el-outro/fit.tsx";

export const meta = {"title":"Outro: features fly in"};

export default (
  <Composition
    id="el-outro"
    background="transparent"
    duration={12}
    fps={60}
    height={1080}
    seed="classic-blue"
    variant="tonal-spot"
    width={1920}
  >
    <Group id="rec">
      <ElOutroFit
        id="fit"
        duration={7}
        scale={[{at: 6.55, value: 1}, {at: 6.95, value: 0.9, ease: "inOutCubic"}]}
        x={960}
        y={540}
      />
    </Group>
    <Rect
      id="c0"
      fill="{md.sys.color.primary-container}"
      h={68}
      motionBlur={360}
      radius={9999}
      scale={[{at: 0.7, value: 0}, {at: 1.3, value: 1, ease: "outBack(1.4)"}]}
      w={353}
      x={[{at: 7, value: 330}, {at: 7.62, value: 548.5, ease: "inOutQuart"}]}
      y={[{at: 0.7, value: 112}, {at: 2.9, value: 100, ease: "inOutSine"}, {at: 5.1, value: 118, ease: "inOutSine"}, {at: 7, value: 118}, {at: 7.62, value: 600, ease: "inOutQuart"}]}
    />
    <Text
      id="ct0"
      align="center"
      color="{md.sys.color.on-primary-container}"
      font="flex"
      motionBlur={360}
      opacity={[{at: 0.766667, value: 0}, {at: 1.266667, value: 1, ease: "out(2)"}]}
      size={28}
      text="Videos are documents"
      weight={600}
      x={[{at: 7, value: 330}, {at: 7.62, value: 548.5, ease: "inOutQuart"}]}
      y={[{at: 0.7, value: 112}, {at: 2.9, value: 100, ease: "inOutSine"}, {at: 5.1, value: 118, ease: "inOutSine"}, {at: 7, value: 118}, {at: 7.62, value: 600, ease: "inOutQuart"}]}
    />
    <Rect
      id="c1"
      fill="{md.sys.color.secondary-container}"
      h={68}
      motionBlur={360}
      radius={9999}
      scale={[{at: 0.916667, value: 0}, {at: 1.516667, value: 1, ease: "outBack(1.4)"}]}
      w={227}
      x={[{at: 7.033333, value: 1590}, {at: 7.653333, value: 858.5, ease: "inOutQuart"}]}
      y={[{at: 0.916667, value: 96}, {at: 3.116667, value: 84, ease: "inOutSine"}, {at: 5.316667, value: 102, ease: "inOutSine"}, {at: 7.033333, value: 102}, {at: 7.653333, value: 600, ease: "inOutQuart"}]}
    />
    <Text
      id="ct1"
      align="center"
      color="{md.sys.color.on-secondary-container}"
      font="flex"
      motionBlur={360}
      opacity={[{at: 0.983333, value: 0}, {at: 1.483333, value: 1, ease: "out(2)"}]}
      size={28}
      text="Frame-exact"
      weight={600}
      x={[{at: 7.033333, value: 1590}, {at: 7.653333, value: 858.5, ease: "inOutQuart"}]}
      y={[{at: 0.916667, value: 96}, {at: 3.116667, value: 84, ease: "inOutSine"}, {at: 5.316667, value: 102, ease: "inOutSine"}, {at: 7.033333, value: 102}, {at: 7.653333, value: 600, ease: "inOutQuart"}]}
    />
    <Rect
      id="c2"
      fill="{md.sys.color.tertiary-container}"
      h={68}
      motionBlur={360}
      radius={9999}
      scale={[{at: 1.133333, value: 0}, {at: 1.733333, value: 1, ease: "outBack(1.4)"}]}
      w={254}
      x={[{at: 7.083333, value: 230}, {at: 7.703333, value: 1119, ease: "inOutQuart"}]}
      y={[{at: 1.133333, value: 400}, {at: 3.333333, value: 388, ease: "inOutSine"}, {at: 5.533333, value: 406, ease: "inOutSine"}, {at: 7.083333, value: 406}, {at: 7.703333, value: 600, ease: "inOutQuart"}]}
    />
    <Text
      id="ct2"
      align="center"
      color="{md.sys.color.on-tertiary-container}"
      font="flex"
      motionBlur={360}
      opacity={[{at: 1.2, value: 0}, {at: 1.7, value: 1, ease: "out(2)"}]}
      size={28}
      text="Lint for motion"
      weight={600}
      x={[{at: 7.083333, value: 230}, {at: 7.703333, value: 1119, ease: "inOutQuart"}]}
      y={[{at: 1.133333, value: 400}, {at: 3.333333, value: 388, ease: "inOutSine"}, {at: 5.533333, value: 406, ease: "inOutSine"}, {at: 7.083333, value: 406}, {at: 7.703333, value: 600, ease: "inOutQuart"}]}
    />
    <Rect
      id="c3"
      fill="{md.sys.color.primary-container}"
      h={68}
      motionBlur={360}
      radius={9999}
      scale={[{at: 1.366667, value: 0}, {at: 1.966667, value: 1, ease: "outBack(1.4)"}]}
      w={282}
      x={[{at: 7.116667, value: 1700}, {at: 7.736667, value: 1407, ease: "inOutQuart"}]}
      y={[{at: 1.366667, value: 360}, {at: 3.566667, value: 348, ease: "inOutSine"}, {at: 5.766667, value: 366, ease: "inOutSine"}, {at: 7.116667, value: 366}, {at: 7.736667, value: 600, ease: "inOutQuart"}]}
    />
    <Text
      id="ct3"
      align="center"
      color="{md.sys.color.on-primary-container}"
      font="flex"
      motionBlur={360}
      opacity={[{at: 1.416667, value: 0}, {at: 1.916667, value: 1, ease: "out(2)"}]}
      size={28}
      text="Taste, measured"
      weight={600}
      x={[{at: 7.116667, value: 1700}, {at: 7.736667, value: 1407, ease: "inOutQuart"}]}
      y={[{at: 1.366667, value: 360}, {at: 3.566667, value: 348, ease: "inOutSine"}, {at: 5.766667, value: 366, ease: "inOutSine"}, {at: 7.116667, value: 366}, {at: 7.736667, value: 600, ease: "inOutQuart"}]}
    />
    <Rect
      id="c4"
      fill="{md.sys.color.tertiary-container}"
      h={68}
      motionBlur={360}
      radius={9999}
      scale={[{at: 1.583333, value: 0}, {at: 2.183333, value: 1, ease: "outBack(1.4)"}]}
      w={317}
      x={[{at: 7.166667, value: 220}, {at: 7.786667, value: 533.5, ease: "inOutQuart"}]}
      y={[{at: 1.583333, value: 740}, {at: 3.783333, value: 728, ease: "inOutSine"}, {at: 5.983333, value: 746, ease: "inOutSine"}, {at: 7.166667, value: 746}, {at: 7.786667, value: 688, ease: "inOutQuart"}]}
    />
    <Text
      id="ct4"
      align="center"
      color="{md.sys.color.on-tertiary-container}"
      font="flex"
      motionBlur={360}
      opacity={[{at: 1.633333, value: 0}, {at: 2.133333, value: 1, ease: "out(2)"}]}
      size={28}
      text="Circle to give notes"
      weight={600}
      x={[{at: 7.166667, value: 220}, {at: 7.786667, value: 533.5, ease: "inOutQuart"}]}
      y={[{at: 1.583333, value: 740}, {at: 3.783333, value: 728, ease: "inOutSine"}, {at: 5.983333, value: 746, ease: "inOutSine"}, {at: 7.166667, value: 746}, {at: 7.786667, value: 688, ease: "inOutQuart"}]}
    />
    <Rect
      id="c5"
      fill="{md.sys.color.secondary-container}"
      h={68}
      motionBlur={360}
      radius={9999}
      scale={[{at: 1.8, value: 0}, {at: 2.4, value: 1, ease: "outBack(1.4)"}]}
      w={269}
      x={[{at: 7.2, value: 1700}, {at: 7.82, value: 846.5, ease: "inOutQuart"}]}
      y={[{at: 1.8, value: 690}, {at: 4, value: 678, ease: "inOutSine"}, {at: 6.2, value: 696, ease: "inOutSine"}, {at: 7.2, value: 696}, {at: 7.82, value: 688, ease: "inOutQuart"}]}
    />
    <Text
      id="ct5"
      align="center"
      color="{md.sys.color.on-secondary-container}"
      font="flex"
      motionBlur={360}
      opacity={[{at: 1.866667, value: 0}, {at: 2.366667, value: 1, ease: "out(2)"}]}
      size={28}
      text="Before and after"
      weight={600}
      x={[{at: 7.2, value: 1700}, {at: 7.82, value: 846.5, ease: "inOutQuart"}]}
      y={[{at: 1.8, value: 690}, {at: 4, value: 678, ease: "inOutSine"}, {at: 6.2, value: 696, ease: "inOutSine"}, {at: 7.2, value: 696}, {at: 7.82, value: 688, ease: "inOutQuart"}]}
    />
    <Rect
      id="c6"
      fill="{md.sys.color.primary-container}"
      h={68}
      motionBlur={360}
      radius={9999}
      scale={[{at: 2.016667, value: 0}, {at: 2.616667, value: 1, ease: "outBack(1.4)"}]}
      w={247}
      x={[{at: 7.233333, value: 560}, {at: 7.853333, value: 1124.5, ease: "inOutQuart"}]}
      y={[{at: 2.016667, value: 990}, {at: 4.216667, value: 978, ease: "inOutSine"}, {at: 6.416667, value: 996, ease: "inOutSine"}, {at: 7.233333, value: 996}, {at: 7.853333, value: 688, ease: "inOutQuart"}]}
    />
    <Text
      id="ct6"
      align="center"
      color="{md.sys.color.on-primary-container}"
      font="flex"
      motionBlur={360}
      opacity={[{at: 2.083333, value: 0}, {at: 2.583333, value: 1, ease: "out(2)"}]}
      size={28}
      text="CLI and MCP"
      weight={600}
      x={[{at: 7.233333, value: 560}, {at: 7.853333, value: 1124.5, ease: "inOutQuart"}]}
      y={[{at: 2.016667, value: 990}, {at: 4.216667, value: 978, ease: "inOutSine"}, {at: 6.416667, value: 996, ease: "inOutSine"}, {at: 7.233333, value: 996}, {at: 7.853333, value: 688, ease: "inOutQuart"}]}
    />
    <Rect
      id="c7"
      fill="{md.sys.color.tertiary-container}"
      h={68}
      motionBlur={360}
      radius={9999}
      scale={[{at: 2.233333, value: 0}, {at: 2.833333, value: 1, ease: "outBack(1.4)"}]}
      w={277}
      x={[{at: 7.283333, value: 1380}, {at: 7.903333, value: 1406.5, ease: "inOutQuart"}]}
      y={[{at: 2.233333, value: 1000}, {at: 4.433333, value: 988, ease: "inOutSine"}, {at: 6.633333, value: 1006, ease: "inOutSine"}, {at: 7.283333, value: 1006}, {at: 7.903333, value: 688, ease: "inOutQuart"}]}
    />
    <Text
      id="ct7"
      align="center"
      color="{md.sys.color.on-tertiary-container}"
      font="flex"
      motionBlur={360}
      opacity={[{at: 2.3, value: 0}, {at: 2.8, value: 1, ease: "out(2)"}]}
      size={28}
      text="Many languages"
      weight={600}
      x={[{at: 7.283333, value: 1380}, {at: 7.903333, value: 1406.5, ease: "inOutQuart"}]}
      y={[{at: 2.233333, value: 1000}, {at: 4.433333, value: 988, ease: "inOutSine"}, {at: 6.633333, value: 1006, ease: "inOutSine"}, {at: 7.283333, value: 1006}, {at: 7.903333, value: 688, ease: "inOutQuart"}]}
    />
    <Rect
      id="tile"
      fill="{md.sys.color.primary-container}"
      h={150}
      opacity={[{at: 7.35, value: 0}, {at: 7.583, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}"}]}
      radius={38}
      scale={[{at: 7.35, value: 0.85}, {at: 7.787, value: 1, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      w={150}
      x={735}
      y={250}
    />
    <Group id="mk">
      <Morph
        id="shape"
        fill="#2b3b66"
        opacity={[{at: 7.45, value: 0}, {at: 7.95, value: 1, ease: "out(2)"}]}
        progress={[{at: 0, value: 0}, {at: 7.55, value: 0}, {at: 7.566667, value: 0.0443}, {at: 7.583333, value: 0.1487}, {at: 7.6, value: 0.2802}, {at: 7.616667, value: 0.4171}, {at: 7.633333, value: 0.5461}, {at: 7.65, value: 0.6598}, {at: 7.666667, value: 0.7552}, {at: 7.683333, value: 0.8319}, {at: 7.7, value: 0.8912}, {at: 7.716667, value: 0.9354}, {at: 7.733333, value: 0.9669}, {at: 7.75, value: 0.9883}, {at: 7.766667, value: 1.002}, {at: 7.783333, value: 1.01}, {at: 7.816667, value: 1.0152}, {at: 7.933333, value: 1.0039}, {at: 8.016667, value: 1.0002}, {at: 8.616667, value: 1}, {at: 8.633333, value: 1}, {at: 8.816667, value: 1}, {at: 11.983333, value: 1}]}
        rotate={[{at: 0, value: -60}, {at: 7.55, value: -60}, {at: 7.566667, value: -58.53}, {at: 7.583333, value: -54.83}, {at: 7.6, value: -49.76}, {at: 7.616667, value: -43.99}, {at: 7.633333, value: -38.01}, {at: 7.65, value: -32.16}, {at: 7.666667, value: -26.66}, {at: 7.683333, value: -21.67}, {at: 7.7, value: -17.24}, {at: 7.716667, value: -13.41}, {at: 7.733333, value: -10.17}, {at: 7.75, value: -7.4727}, {at: 7.766667, value: -5.2813}, {at: 7.783333, value: -3.5351}, {at: 7.8, value: -2.1746}, {at: 7.816667, value: -1.1414}, {at: 7.833333, value: -0.3802}, {at: 7.85, value: 0.1594}, {at: 7.866667, value: 0.5221}, {at: 7.883333, value: 0.7468}, {at: 7.916667, value: 0.9087}, {at: 7.95, value: 0.8456}, {at: 8.1, value: 0.164}, {at: 8.216667, value: -0.0009}, {at: 9.65, value: 0}, {at: 11.983333, value: 0}]}
        scale={[{at: 7.45, value: 0.588}, {at: 8.05, value: 0.98, ease: 'outBack(1.4)'}]}
        x={735}
        y={250}
      >
        <Circle id="from" />
        <SoftBurst id="to" />
      </Morph>
    </Group>
    <Text
      id="word"
      align="center"
      color="{md.sys.color.on-surface}"
      font="flex"
      size={140}
      split="chars"
      stagger={0.06}
      text="MOGA"
      unitOpacity={[{at: 7.5, value: 0}, {at: 7.9, value: 1, ease: "out(3)"}]}
      unitY={[{at: 7.5, value: 24}, {at: 7.9, value: 0, ease: "out(3)"}]}
      weight={800}
      x={1060}
      y={250}
    />
    <Text
      id="made"
      align="center"
      color="{md.sys.color.on-surface}"
      font="flex"
      size={56}
      split="chars"
      stagger={0.03}
      text="Speak it, sketch it: on MOGA, creation keeps up with you."
      unitBlur={[{at: 7.9, value: 10}, {at: 8.825, value: 0, spring: {stiffness: 100, damping: 1}}]}
      unitOpacity={[{at: 7.9, value: 0}, {at: 8.825, value: 1, spring: {stiffness: 100, damping: 1}}]}
      unitY={[{at: 7.9, value: 14}, {at: 8.825, value: 0, spring: {stiffness: 100, damping: 1}}]}
      weight={800}
      x={960}
      y={450}
    />
    <Rect
      id="cta"
      fill="{md.sys.color.primary}"
      h={88}
      radius={9999}
      scale={[{at: 8.6, value: 0}, {at: 9.2, value: 1, ease: "outBack(1.4)"}]}
      w={340}
      x={820}
      y={820}
    />
    <Text
      id="cta-t"
      align="center"
      color="{md.sys.color.on-primary}"
      font="flex"
      opacity={[{at: 8.666667, value: 0}, {at: 9.166667, value: 1, ease: "out(2)"}]}
      size={34}
      text="Join the waitlist"
      weight={700}
      x={820}
      y={820}
    />
    <Text
      id="url"
      align="center"
      color="{md.sys.color.primary}"
      font="flex"
      opacity={[{at: 8.8, value: 0}, {at: 9.3, value: 1, ease: "out(2)"}]}
      size={36}
      text="trymoga.app"
      weight={700}
      x={1130}
      y={820}
    />
  </Composition>
);
