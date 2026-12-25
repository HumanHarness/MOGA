// Converted by engine/convert.ts from examples/sample, composition "el-logo-charge". Do not edit; edit the source and convert again.
import ElLogoChargeMark from "./el-logo-charge/mark.tsx";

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
      h={[{at: 0, value: 56}, {at: 0.35, value: 56}, {at: 0.366667, value: 61.53}, {at: 0.383333, value: 66.45}, {at: 0.4, value: 70.77}, {at: 0.416667, value: 74.47}, {at: 0.433333, value: 77.57}, {at: 0.45, value: 80.06}, {at: 0.466667, value: 81.95}, {at: 0.483333, value: 83.22}, {at: 0.5, value: 83.89}, {at: 0.516667, value: 84}, {at: 0.533333, value: 83.83}, {at: 0.55, value: 83.34}, {at: 0.566667, value: 82.53}, {at: 0.583333, value: 81.43}, {at: 0.6, value: 80.05}, {at: 0.616667, value: 78.44}, {at: 0.633333, value: 76.62}, {at: 0.65, value: 74.65}, {at: 0.716667, value: 66.17}, {at: 0.733333, value: 64.15}, {at: 0.75, value: 62.27}, {at: 0.766667, value: 60.57}, {at: 0.783333, value: 59.09}, {at: 0.8, value: 57.88}, {at: 0.816667, value: 56.95}, {at: 0.833333, value: 56.32}, {at: 0.85, value: 56.03}, {at: 0.95, value: 56}, {at: 0.966667, value: 61.53}, {at: 0.983333, value: 66.45}, {at: 1, value: 70.77}, {at: 1.016667, value: 74.47}, {at: 1.033333, value: 77.57}, {at: 1.05, value: 80.06}, {at: 1.066667, value: 81.95}, {at: 1.083333, value: 83.22}, {at: 1.1, value: 83.89}, {at: 1.116667, value: 84}, {at: 1.133333, value: 83.83}, {at: 1.15, value: 83.34}, {at: 1.166667, value: 82.53}, {at: 1.183333, value: 81.43}, {at: 1.2, value: 80.05}, {at: 1.216667, value: 78.44}, {at: 1.233333, value: 76.62}, {at: 1.25, value: 74.65}, {at: 1.316667, value: 66.17}, {at: 1.333333, value: 64.15}, {at: 1.35, value: 62.27}, {at: 1.366667, value: 60.57}, {at: 1.383333, value: 59.09}, {at: 1.4, value: 57.88}, {at: 1.416667, value: 56.86}, {at: 1.433333, value: 56.01}, {at: 1.483333, value: 54.14}, {at: 1.5, value: 53.36}, {at: 1.516667, value: 52.48}, {at: 1.533333, value: 51.5}, {at: 1.566667, value: 49.33}, {at: 1.65, value: 43.56}, {at: 1.683333, value: 41.52}, {at: 1.7, value: 40.64}, {at: 1.716667, value: 39.86}, {at: 1.733333, value: 39.21}, {at: 1.75, value: 38.69}, {at: 1.766667, value: 38.31}, {at: 1.783333, value: 38.08}, {at: 1.8, value: 38}, {at: 1.816667, value: 42.8}, {at: 1.833333, value: 57.2}, {at: 1.85, value: 81.2}, {at: 1.866667, value: 114.79}, {at: 1.883333, value: 157.99}, {at: 1.9, value: 210.78}, {at: 1.916667, value: 273.17}, {at: 1.933333, value: 330}, {at: 1.95, value: 312.42}, {at: 1.966667, value: 297.47}, {at: 1.983333, value: 285.14}, {at: 2, value: 275.43}, {at: 2.016667, value: 268.35}, {at: 2.033333, value: 263.89}, {at: 2.05, value: 262.05}, {at: 2.066667, value: 262.8}, {at: 2.083333, value: 264.68}, {at: 2.116667, value: 269.51}, {at: 2.133333, value: 271.83}, {at: 2.15, value: 273.88}, {at: 2.166667, value: 275.59}, {at: 2.183333, value: 276.97}, {at: 2.2, value: 278.04}, {at: 2.216667, value: 278.84}, {at: 2.233333, value: 279.4}, {at: 2.25, value: 279.79}, {at: 2.266667, value: 280.04}, {at: 2.283333, value: 280.18}, {at: 2.333333, value: 280.26}, {at: 2.45, value: 280.05}, {at: 2.566667, value: 280}, {at: 5.233333, value: 280}]}
      opacity={[{at: 0.1, value: 0}, {at: 0.6, value: 1, ease: "out(2)"}]}
      radius={70}
      w={[{at: 0, value: 56}, {at: 0.35, value: 56}, {at: 0.366667, value: 61.53}, {at: 0.383333, value: 66.45}, {at: 0.4, value: 70.77}, {at: 0.416667, value: 74.47}, {at: 0.433333, value: 77.57}, {at: 0.45, value: 80.06}, {at: 0.466667, value: 81.95}, {at: 0.483333, value: 83.22}, {at: 0.5, value: 83.89}, {at: 0.516667, value: 84}, {at: 0.533333, value: 83.83}, {at: 0.55, value: 83.34}, {at: 0.566667, value: 82.53}, {at: 0.583333, value: 81.43}, {at: 0.6, value: 80.05}, {at: 0.616667, value: 78.44}, {at: 0.633333, value: 76.62}, {at: 0.65, value: 74.65}, {at: 0.716667, value: 66.17}, {at: 0.733333, value: 64.15}, {at: 0.75, value: 62.27}, {at: 0.766667, value: 60.57}, {at: 0.783333, value: 59.09}, {at: 0.8, value: 57.88}, {at: 0.816667, value: 56.95}, {at: 0.833333, value: 56.32}, {at: 0.85, value: 56.03}, {at: 0.95, value: 56}, {at: 0.966667, value: 61.53}, {at: 0.983333, value: 66.45}, {at: 1, value: 70.77}, {at: 1.016667, value: 74.47}, {at: 1.033333, value: 77.57}, {at: 1.05, value: 80.06}, {at: 1.066667, value: 81.95}, {at: 1.083333, value: 83.22}, {at: 1.1, value: 83.89}, {at: 1.116667, value: 84}, {at: 1.133333, value: 83.83}, {at: 1.15, value: 83.34}, {at: 1.166667, value: 82.53}, {at: 1.183333, value: 81.43}, {at: 1.2, value: 80.05}, {at: 1.216667, value: 78.44}, {at: 1.233333, value: 76.62}, {at: 1.25, value: 74.65}, {at: 1.316667, value: 66.17}, {at: 1.333333, value: 64.15}, {at: 1.35, value: 62.27}, {at: 1.366667, value: 60.57}, {at: 1.383333, value: 59.09}, {at: 1.4, value: 57.88}, {at: 1.416667, value: 57.03}, {at: 1.433333, value: 56.66}, {at: 1.45, value: 56.79}, {at: 1.466667, value: 57.34}, {at: 1.483333, value: 58.07}, {at: 1.5, value: 58.93}, {at: 1.516667, value: 59.91}, {at: 1.533333, value: 61}, {at: 1.566667, value: 63.41}, {at: 1.65, value: 69.83}, {at: 1.683333, value: 72.09}, {at: 1.7, value: 73.07}, {at: 1.716667, value: 73.93}, {at: 1.733333, value: 74.66}, {at: 1.75, value: 75.24}, {at: 1.766667, value: 75.66}, {at: 1.783333, value: 75.91}, {at: 1.8, value: 76}, {at: 1.816667, value: 78.7}, {at: 1.833333, value: 86.78}, {at: 1.85, value: 100.26}, {at: 1.866667, value: 119.13}, {at: 1.883333, value: 143.39}, {at: 1.9, value: 173.04}, {at: 1.916667, value: 208.08}, {at: 1.933333, value: 240}, {at: 1.95, value: 255.51}, {at: 1.966667, value: 268.7}, {at: 1.983333, value: 279.58}, {at: 2, value: 288.15}, {at: 2.016667, value: 294.4}, {at: 2.033333, value: 298.33}, {at: 2.05, value: 299.95}, {at: 2.066667, value: 299.11}, {at: 2.083333, value: 297.03}, {at: 2.1, value: 294.4}, {at: 2.116667, value: 291.66}, {at: 2.133333, value: 289.08}, {at: 2.15, value: 286.8}, {at: 2.166667, value: 284.9}, {at: 2.183333, value: 283.36}, {at: 2.2, value: 282.18}, {at: 2.216667, value: 281.29}, {at: 2.233333, value: 280.66}, {at: 2.25, value: 280.23}, {at: 2.266667, value: 279.96}, {at: 2.283333, value: 279.8}, {at: 2.333333, value: 279.71}, {at: 2.45, value: 279.95}, {at: 2.566667, value: 280}, {at: 5.233333, value: 280}]}
      x={960}
      y={430}
    />
    <ElLogoChargeMark id="mark" opacity={[{at: 2, value: 0}, {at: 2.5, value: 1, ease: "out(2)"}]} x={960} y={430} />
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
      text="你的审美，AI 记得住。"
      unitBlur={[{at: 3.25, value: 10}, {at: 4.175, value: 0, spring: {stiffness: 100, damping: 1}}]}
      unitOpacity={[{at: 3.25, value: 0}, {at: 4.175, value: 1, spring: {stiffness: 100, damping: 1}}]}
      unitY={[{at: 3.25, value: 14}, {at: 4.175, value: 0, spring: {stiffness: 100, damping: 1}}]}
      weight={500}
      x={960}
      y={845}
    />
  </Composition>
);
