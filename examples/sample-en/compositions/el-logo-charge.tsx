import SoftBurst from "@moga/m3e/soft-burst.tsx";
import Cookie9 from "@moga/m3e/cookie-9.tsx";
import Pentagon from "@moga/m3e/pentagon.tsx";
import Pill from "@moga/m3e/pill.tsx";
import Sunny from "@moga/m3e/sunny.tsx";
import Cookie4 from "@moga/m3e/cookie-4.tsx";
import Oval from "@moga/m3e/oval.tsx";

export const meta = {"title":"Opening logo (charged)"};

export default (
  <Composition
    id="el-logo-charge"
    background="transparent"
    duration={5.25}
    fps={60}
    height={1080}
    seed="classic-blue"
    variant="tonal-spot"
    width={1920}
  >
    <Rect
      id="beat0"
      fill="{md.sys.color.primary-container}"
      h={[{at: 0.35, value: 70}, {at: 1.25, value: 220, ease: "outCubic"}]}
      opacity={[{at: 0.35, value: 0}, {at: 0.4, value: 0.45}, {at: 1.25, value: 0, ease: "outQuad"}]}
      radius={9999}
      w={[{at: 0.35, value: 70}, {at: 1.25, value: 220, ease: "outCubic"}]}
      x={960}
      y={430}
    />
    <Rect
      id="beat1"
      fill="{md.sys.color.primary-container}"
      h={[{at: 0.95, value: 70}, {at: 1.85, value: 270, ease: "outCubic"}]}
      opacity={[{at: 0.95, value: 0}, {at: 1, value: 0.57}, {at: 1.85, value: 0, ease: "outQuad"}]}
      radius={9999}
      w={[{at: 0.95, value: 70}, {at: 1.85, value: 270, ease: "outCubic"}]}
      x={960}
      y={430}
    />
    <Rect
      id="shock"
      fill="{md.sys.color.primary-container}"
      h={[{at: 1.916667, value: 300}, {at: 3.016667, value: 1500, ease: "outCubic"}]}
      opacity={[{at: 1.916667, value: 0}, {at: 1.966667, value: 0.55}, {at: 3.016667, value: 0, ease: "outQuad"}]}
      radius={9999}
      w={[{at: 1.916667, value: 300}, {at: 3.016667, value: 1500, ease: "outCubic"}]}
      x={960}
      y={430}
    />
    <Rect
      id="tile"
      fill="{md.sys.color.primary-container}"
      h={[{at: 0, value: 56}, {at: 0.35, value: 56}, {at: 0.366667, value: 61.53}, {at: 0.383333, value: 66.45}, {at: 0.4, value: 70.77}, {at: 0.416667, value: 74.47}, {at: 0.433333, value: 77.57}, {at: 0.45, value: 80.06}, {at: 0.466667, value: 81.95}, {at: 0.483333, value: 83.22}, {at: 0.5, value: 83.89}, {at: 0.516667, value: 84}, {at: 0.533333, value: 83.83}, {at: 0.55, value: 83.34}, {at: 0.566667, value: 82.53}, {at: 0.583333, value: 81.43}, {at: 0.6, value: 80.05}, {at: 0.616667, value: 78.44}, {at: 0.633333, value: 76.62}, {at: 0.65, value: 74.65}, {at: 0.716667, value: 66.17}, {at: 0.733333, value: 64.15}, {at: 0.75, value: 62.27}, {at: 0.766667, value: 60.57}, {at: 0.783333, value: 59.09}, {at: 0.8, value: 57.88}, {at: 0.816667, value: 56.95}, {at: 0.833333, value: 56.32}, {at: 0.85, value: 56.03}, {at: 0.866667, value: 56}, {at: 0.95, value: 56}, {at: 0.966667, value: 61.53}, {at: 0.983333, value: 66.45}, {at: 1, value: 70.77}, {at: 1.016667, value: 74.47}, {at: 1.033333, value: 77.57}, {at: 1.05, value: 80.06}, {at: 1.066667, value: 81.95}, {at: 1.083333, value: 83.22}, {at: 1.1, value: 83.89}, {at: 1.116667, value: 84}, {at: 1.133333, value: 83.83}, {at: 1.15, value: 83.34}, {at: 1.166667, value: 82.53}, {at: 1.183333, value: 81.43}, {at: 1.2, value: 80.05}, {at: 1.216667, value: 78.44}, {at: 1.233333, value: 76.62}, {at: 1.25, value: 74.65}, {at: 1.316667, value: 66.17}, {at: 1.333333, value: 64.15}, {at: 1.35, value: 62.27}, {at: 1.366667, value: 60.57}, {at: 1.383333, value: 59.09}, {at: 1.4, value: 57.88}, {at: 1.416667, value: 56.86}, {at: 1.433333, value: 56.01}, {at: 1.483333, value: 54.14}, {at: 1.5, value: 53.36}, {at: 1.516667, value: 52.48}, {at: 1.533333, value: 51.5}, {at: 1.566667, value: 49.33}, {at: 1.65, value: 43.56}, {at: 1.683333, value: 41.52}, {at: 1.7, value: 40.64}, {at: 1.716667, value: 39.86}, {at: 1.733333, value: 39.21}, {at: 1.75, value: 38.69}, {at: 1.766667, value: 38.31}, {at: 1.783333, value: 38.08}, {at: 1.8, value: 38}, {at: 1.816667, value: 42.8}, {at: 1.833333, value: 57.2}, {at: 1.85, value: 81.2}, {at: 1.866667, value: 114.79}, {at: 1.883333, value: 157.99}, {at: 1.9, value: 210.78}, {at: 1.916667, value: 273.17}, {at: 1.933333, value: 330}, {at: 1.95, value: 312.42}, {at: 1.966667, value: 297.47}, {at: 1.983333, value: 285.14}, {at: 2, value: 275.43}, {at: 2.016667, value: 268.35}, {at: 2.033333, value: 263.89}, {at: 2.05, value: 262.05}, {at: 2.066667, value: 262.8}, {at: 2.083333, value: 264.68}, {at: 2.116667, value: 269.51}, {at: 2.133333, value: 271.83}, {at: 2.15, value: 273.88}, {at: 2.166667, value: 275.59}, {at: 2.183333, value: 276.97}, {at: 2.2, value: 278.04}, {at: 2.216667, value: 278.84}, {at: 2.233333, value: 279.4}, {at: 2.25, value: 279.79}, {at: 2.266667, value: 280.04}, {at: 2.283333, value: 280.18}, {at: 2.316667, value: 280.27}, {at: 2.516667, value: 280}, {at: 3.383333, value: 280}, {at: 3.4, value: 280}, {at: 3.516667, value: 280}, {at: 5.233333, value: 280}]}
      opacity={[{at: 0.1, value: 0}, {at: 0.6, value: 1, ease: "out(2)"}]}
      radius={70}
      w={[{at: 0, value: 56}, {at: 0.35, value: 56}, {at: 0.366667, value: 61.53}, {at: 0.383333, value: 66.45}, {at: 0.4, value: 70.77}, {at: 0.416667, value: 74.47}, {at: 0.433333, value: 77.57}, {at: 0.45, value: 80.06}, {at: 0.466667, value: 81.95}, {at: 0.483333, value: 83.22}, {at: 0.5, value: 83.89}, {at: 0.516667, value: 84}, {at: 0.533333, value: 83.83}, {at: 0.55, value: 83.34}, {at: 0.566667, value: 82.53}, {at: 0.583333, value: 81.43}, {at: 0.6, value: 80.05}, {at: 0.616667, value: 78.44}, {at: 0.633333, value: 76.62}, {at: 0.65, value: 74.65}, {at: 0.716667, value: 66.17}, {at: 0.733333, value: 64.15}, {at: 0.75, value: 62.27}, {at: 0.766667, value: 60.57}, {at: 0.783333, value: 59.09}, {at: 0.8, value: 57.88}, {at: 0.816667, value: 56.95}, {at: 0.833333, value: 56.32}, {at: 0.85, value: 56.03}, {at: 0.866667, value: 56}, {at: 0.95, value: 56}, {at: 0.966667, value: 61.53}, {at: 0.983333, value: 66.45}, {at: 1, value: 70.77}, {at: 1.016667, value: 74.47}, {at: 1.033333, value: 77.57}, {at: 1.05, value: 80.06}, {at: 1.066667, value: 81.95}, {at: 1.083333, value: 83.22}, {at: 1.1, value: 83.89}, {at: 1.116667, value: 84}, {at: 1.133333, value: 83.83}, {at: 1.15, value: 83.34}, {at: 1.166667, value: 82.53}, {at: 1.183333, value: 81.43}, {at: 1.2, value: 80.05}, {at: 1.216667, value: 78.44}, {at: 1.233333, value: 76.62}, {at: 1.25, value: 74.65}, {at: 1.316667, value: 66.17}, {at: 1.333333, value: 64.15}, {at: 1.35, value: 62.27}, {at: 1.366667, value: 60.57}, {at: 1.383333, value: 59.09}, {at: 1.4, value: 57.88}, {at: 1.416667, value: 57.03}, {at: 1.433333, value: 56.66}, {at: 1.45, value: 56.79}, {at: 1.466667, value: 57.34}, {at: 1.483333, value: 58.07}, {at: 1.5, value: 58.93}, {at: 1.516667, value: 59.91}, {at: 1.533333, value: 61}, {at: 1.566667, value: 63.41}, {at: 1.65, value: 69.83}, {at: 1.683333, value: 72.09}, {at: 1.7, value: 73.07}, {at: 1.716667, value: 73.93}, {at: 1.733333, value: 74.66}, {at: 1.75, value: 75.24}, {at: 1.766667, value: 75.66}, {at: 1.783333, value: 75.91}, {at: 1.8, value: 76}, {at: 1.816667, value: 78.7}, {at: 1.833333, value: 86.78}, {at: 1.85, value: 100.26}, {at: 1.866667, value: 119.13}, {at: 1.883333, value: 143.39}, {at: 1.9, value: 173.04}, {at: 1.916667, value: 208.08}, {at: 1.933333, value: 240}, {at: 1.95, value: 255.51}, {at: 1.966667, value: 268.7}, {at: 1.983333, value: 279.58}, {at: 2, value: 288.15}, {at: 2.016667, value: 294.4}, {at: 2.033333, value: 298.33}, {at: 2.05, value: 299.95}, {at: 2.066667, value: 299.11}, {at: 2.083333, value: 297.03}, {at: 2.1, value: 294.4}, {at: 2.116667, value: 291.66}, {at: 2.133333, value: 289.08}, {at: 2.15, value: 286.8}, {at: 2.166667, value: 284.9}, {at: 2.183333, value: 283.36}, {at: 2.2, value: 282.18}, {at: 2.216667, value: 281.29}, {at: 2.233333, value: 280.66}, {at: 2.25, value: 280.23}, {at: 2.266667, value: 279.96}, {at: 2.283333, value: 279.8}, {at: 2.316667, value: 279.7}, {at: 2.433333, value: 279.92}, {at: 2.516667, value: 280}, {at: 3.383333, value: 280}, {at: 3.4, value: 280}, {at: 3.533333, value: 280}, {at: 5.233333, value: 280}]}
      x={960}
      y={430}
    />
    <Group id="mark">
      <Morph
        id="shape"
        fill="#2b3b66"
        opacity={[{at: 2, value: 0}, {at: 2.5, value: 1, ease: "out(2)"}]}
        progress={[{at: 0, value: 46.07}, {at: 2, value: 46.07}, {at: 2.016667, value: 46.16}, {at: 2.033333, value: 46.27}, {at: 2.066667, value: 46.5}, {at: 2.083333, value: 46.62}, {at: 2.1, value: 46.72}, {at: 2.116667, value: 46.81}, {at: 2.133333, value: 46.89}, {at: 2.15, value: 46.95}, {at: 2.166667, value: 47}, {at: 2.183333, value: 47.04}, {at: 2.2, value: 47.07}, {at: 2.216667, value: 47.08}, {at: 2.233333, value: 47.09}, {at: 2.25, value: 47.1}, {at: 2.266667, value: 47.09}, {at: 2.3, value: 47.08}, {at: 2.366667, value: 47.03}, {at: 2.4, value: 47.02}, {at: 2.433333, value: 47}, {at: 2.483333, value: 46.99}, {at: 2.533333, value: 46.99}, {at: 2.616667, value: 47}, {at: 2.633333, value: 47.01}, {at: 2.65, value: 47.07}, {at: 2.666667, value: 47.16}, {at: 2.683333, value: 47.27}, {at: 2.716667, value: 47.5}, {at: 2.733333, value: 47.62}, {at: 2.75, value: 47.72}, {at: 2.766667, value: 47.81}, {at: 2.783333, value: 47.89}, {at: 2.8, value: 47.95}, {at: 2.816667, value: 48}, {at: 2.833333, value: 48.04}, {at: 2.85, value: 48.07}, {at: 2.866667, value: 48.08}, {at: 2.883333, value: 48.09}, {at: 2.9, value: 48.1}, {at: 2.933333, value: 48.09}, {at: 3.033333, value: 48.02}, {at: 3.066667, value: 48.01}, {at: 3.1, value: 48}, {at: 3.133333, value: 47.99}, {at: 3.183333, value: 47.99}, {at: 3.316667, value: 48}, {at: 3.333333, value: 48.01}, {at: 3.35, value: 48.05}, {at: 3.366667, value: 48.1}, {at: 3.383333, value: 48.16}, {at: 3.4, value: 48.23}, {at: 3.45, value: 48.44}, {at: 3.483333, value: 48.58}, {at: 3.5, value: 48.64}, {at: 3.516667, value: 48.69}, {at: 3.533333, value: 48.74}, {at: 3.55, value: 48.79}, {at: 3.566667, value: 48.83}, {at: 3.583333, value: 48.87}, {at: 3.6, value: 48.9}, {at: 3.633333, value: 48.96}, {at: 3.666667, value: 49}, {at: 3.7, value: 49.03}, {at: 3.733333, value: 49.05}, {at: 3.783333, value: 49.07}, {at: 3.833333, value: 49.09}, {at: 3.9, value: 49.09}, {at: 4.1, value: 49.1}, {at: 5.233333, value: 49.1}]}
        rotate={[{at: 0, value: 6448.84}, {at: 2, value: 6448.84}, {at: 2.016667, value: 6458.2}, {at: 2.033333, value: 6469.21}, {at: 2.066667, value: 6492.83}, {at: 2.083333, value: 6504.22}, {at: 2.1, value: 6514.78}, {at: 2.116667, value: 6524.27}, {at: 2.133333, value: 6532.56}, {at: 2.15, value: 6539.6}, {at: 2.166667, value: 6545.43}, {at: 2.183333, value: 6550.13}, {at: 2.2, value: 6553.8}, {at: 2.216667, value: 6556.59}, {at: 2.233333, value: 6558.64}, {at: 2.25, value: 6560.1}, {at: 2.266667, value: 6561.1}, {at: 2.283333, value: 6561.78}, {at: 2.3, value: 6562.23}, {at: 2.366667, value: 6563.47}, {at: 2.383333, value: 6563.91}, {at: 2.4, value: 6564.45}, {at: 2.416667, value: 6565.11}, {at: 2.433333, value: 6565.88}, {at: 2.45, value: 6566.77}, {at: 2.483333, value: 6568.85}, {at: 2.5, value: 6570.02}, {at: 2.533333, value: 6572.53}, {at: 2.616667, value: 6579.31}, {at: 2.633333, value: 6582.17}, {at: 2.65, value: 6588.84}, {at: 2.666667, value: 6598.2}, {at: 2.683333, value: 6609.21}, {at: 2.716667, value: 6632.83}, {at: 2.733333, value: 6644.22}, {at: 2.75, value: 6654.78}, {at: 2.766667, value: 6664.27}, {at: 2.783333, value: 6672.56}, {at: 2.8, value: 6679.6}, {at: 2.816667, value: 6685.43}, {at: 2.833333, value: 6690.13}, {at: 2.85, value: 6693.8}, {at: 2.866667, value: 6696.59}, {at: 2.883333, value: 6698.64}, {at: 2.9, value: 6700.1}, {at: 2.916667, value: 6701.1}, {at: 2.933333, value: 6701.78}, {at: 2.95, value: 6702.23}, {at: 3, value: 6703.13}, {at: 3.033333, value: 6703.89}, {at: 3.066667, value: 6705.02}, {at: 3.1, value: 6706.52}, {at: 3.116667, value: 6707.39}, {at: 3.15, value: 6709.29}, {at: 3.266667, value: 6716.64}, {at: 3.316667, value: 6719.69}, {at: 3.333333, value: 6722.02}, {at: 3.35, value: 6726.21}, {at: 3.366667, value: 6731.72}, {at: 3.383333, value: 6738.13}, {at: 3.4, value: 6745.08}, {at: 3.433333, value: 6759.54}, {at: 3.45, value: 6766.66}, {at: 3.466667, value: 6773.53}, {at: 3.483333, value: 6780.07}, {at: 3.5, value: 6786.21}, {at: 3.516667, value: 6791.92}, {at: 3.533333, value: 6797.19}, {at: 3.55, value: 6802.01}, {at: 3.566667, value: 6806.39}, {at: 3.583333, value: 6810.36}, {at: 3.6, value: 6813.93}, {at: 3.616667, value: 6817.13}, {at: 3.633333, value: 6819.99}, {at: 3.65, value: 6822.53}, {at: 3.666667, value: 6824.79}, {at: 3.683333, value: 6826.78}, {at: 3.7, value: 6828.54}, {at: 3.716667, value: 6830.09}, {at: 3.733333, value: 6831.46}, {at: 3.75, value: 6832.65}, {at: 3.766667, value: 6833.7}, {at: 3.783333, value: 6834.62}, {at: 3.8, value: 6835.42}, {at: 3.833333, value: 6836.73}, {at: 3.85, value: 6837.27}, {at: 3.883333, value: 6838.13}, {at: 3.916667, value: 6838.79}, {at: 3.95, value: 6839.27}, {at: 3.983333, value: 6839.62}, {at: 4.016667, value: 6839.86}, {at: 4.05, value: 6840.02}, {at: 4.1, value: 6840.1}, {at: 5.233333, value: 6840.1}]}
        scale={1.817}
        x={960}
        y={430}
      >
        <SoftBurst id="s0" />
        <Cookie9 id="s1" />
        <Pentagon id="s2" />
        <Pill id="s3" />
        <Sunny id="s4" />
        <Cookie4 id="s5" />
        <Oval id="s6" />
        <SoftBurst id="s7" />
        <Cookie9 id="s8" />
        <Pentagon id="s9" />
        <Pill id="s10" />
        <Sunny id="s11" />
        <Cookie4 id="s12" />
        <Oval id="s13" />
        <SoftBurst id="s14" />
        <Cookie9 id="s15" />
        <Pentagon id="s16" />
        <Pill id="s17" />
        <Sunny id="s18" />
        <Cookie4 id="s19" />
        <Oval id="s20" />
        <SoftBurst id="s21" />
        <Cookie9 id="s22" />
        <Pentagon id="s23" />
        <Pill id="s24" />
        <Sunny id="s25" />
        <Cookie4 id="s26" />
        <Oval id="s27" />
        <SoftBurst id="s28" />
        <Cookie9 id="s29" />
        <Pentagon id="s30" />
        <Pill id="s31" />
        <Sunny id="s32" />
        <Cookie4 id="s33" />
        <Oval id="s34" />
        <SoftBurst id="s35" />
        <Cookie9 id="s36" />
        <Pentagon id="s37" />
        <Pill id="s38" />
        <Sunny id="s39" />
        <Cookie4 id="s40" />
        <Oval id="s41" />
        <SoftBurst id="s42" />
        <Cookie9 id="s43" />
        <Pentagon id="s44" />
        <Pill id="s45" />
        <Sunny id="s46" />
        <Cookie4 id="s47" />
        <Oval id="s48" />
        <SoftBurst id="s49" />
        <Cookie9 id="s50" />
      </Morph>
    </Group>
    <Text
      id="word"
      align="center"
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 4.85, value: 1}, {at: 5.25, value: 0, ease: "inOutSine"}]}
      size={180}
      split="chars"
      stagger={0.07}
      text="MOGA"
      unitOpacity={[{at: 2.5, value: 0}, {at: 2.9, value: 1, ease: "out(3)"}]}
      unitWeight={[{at: 2.5, value: 100}, {at: 3.1, value: 800, spring: "{md.sys.motion.spring.expressive.spatial.slow}"}]}
      unitY={[{at: 2.5, value: 24}, {at: 2.9, value: 0, ease: "out(3)"}]}
      weight={800}
      x={960}
      y={710}
    />
    <Text
      id="tagline"
      align="center"
      color="{md.sys.color.on-surface-variant}"
      font="flex"
      opacity={[{at: 4.85, value: 1}, {at: 5.25, value: 0, ease: "inOutSine"}]}
      size={46}
      split="chars"
      stagger={0.04}
      text="AI that remembers your taste."
      unitBlur={[{at: 3.25, value: 10}, {at: 4.175, value: 0, spring: {stiffness: 100, damping: 1}}]}
      unitOpacity={[{at: 3.25, value: 0}, {at: 4.175, value: 1, spring: {stiffness: 100, damping: 1}}]}
      unitY={[{at: 3.25, value: 14}, {at: 4.175, value: 0, spring: {stiffness: 100, damping: 1}}]}
      weight={500}
      x={960}
      y={845}
    />
  </Composition>
);
