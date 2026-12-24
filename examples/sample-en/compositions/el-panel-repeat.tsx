import ElPanelRepeatStampClipShown from "./el-panel-repeat/stamp-clip-shown.tsx";

export const meta = {"title":"Panel: said ten times"};

export default (
  <Composition
    id="el-panel-repeat"
    background="transparent"
    duration={8.566667}
    fps={60}
    height={1080}
    seed="classic-blue"
    variant="tonal-spot"
    width={1920}
  >
    <Rect
      id="chat"
      fill="{md.sys.color.surface-container-low}"
      h={900}
      opacity={[{at: 0.1, value: 0}, {at: 0.333, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}"}]}
      radius={32}
      scale={[{at: 0.1, value: 0.85}, {at: 0.537, value: 1, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      w={820}
      x={560}
      y={540}
    />
    <Text
      id="chat-h"
      align="left"
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 0.2, value: 0}, {at: 0.7, value: 1, ease: "out(2)"}, {at: 4.766667, value: 1}, {at: 5.266667, value: 0.4786, ease: "inOutSine"}]}
      size={34}
      text="Chat"
      w={300}
      weight={700}
      x={340}
      y={150}
    />
    <Group id="b0@clip">
      <Rect id="box" fill="#fff" h={640} off={true} w={820} x={560} y={540} />
      <Rect
        id="b0"
        fill="{md.sys.color.primary-container}"
        h={76}
        matte={ref("box")}
        opacity={[{at: 0.45, value: 0}, {at: 0.95, value: 1, ease: "out(2)"}, {at: 2.516667, value: 1}, {at: 2.566667, value: 0}]}
        radius={28}
        w={394}
        x={729}
        y={[{at: 0, value: 780}, {at: 0.45, value: 780}, {at: 0.466667, value: 775.82}, {at: 0.483333, value: 771.83}, {at: 0.5, value: 768.04}, {at: 0.516667, value: 764.44}, {at: 0.533333, value: 761.02}, {at: 0.55, value: 757.78}, {at: 0.566667, value: 754.72}, {at: 0.583333, value: 751.83}, {at: 0.6, value: 749.1}, {at: 0.616667, value: 746.54}, {at: 0.633333, value: 744.13}, {at: 0.65, value: 741.87}, {at: 0.666667, value: 739.75}, {at: 0.683333, value: 737.78}, {at: 0.7, value: 735.94}, {at: 0.716667, value: 734.23}, {at: 0.733333, value: 732.65}, {at: 0.75, value: 731.2}, {at: 0.766667, value: 729.85}, {at: 0.783333, value: 728.62}, {at: 0.8, value: 727.5}, {at: 0.816667, value: 726.48}, {at: 0.833333, value: 725.55}, {at: 0.866667, value: 723.98}, {at: 0.9, value: 722.73}, {at: 0.916667, value: 722.22}, {at: 0.95, value: 721.4}, {at: 0.966667, value: 721.08}, {at: 1, value: 720.59}, {at: 1.033333, value: 720.28}, {at: 1.066667, value: 720.1}, {at: 1.083333, value: 696.41}, {at: 1.1, value: 675.37}, {at: 1.116667, value: 656.81}, {at: 1.133333, value: 640.58}, {at: 1.15, value: 626.51}, {at: 1.166667, value: 614.44}, {at: 1.183333, value: 604.23}, {at: 1.2, value: 595.72}, {at: 1.216667, value: 588.75}, {at: 1.233333, value: 583.17}, {at: 1.25, value: 578.82}, {at: 1.266667, value: 575.56}, {at: 1.283333, value: 573.22}, {at: 1.3, value: 571.65}, {at: 1.316667, value: 570.69}, {at: 1.333333, value: 570.21}, {at: 1.35, value: 570.03}, {at: 1.366667, value: 570}, {at: 1.583333, value: 570}, {at: 1.6, value: 546.36}, {at: 1.616667, value: 525.35}, {at: 1.633333, value: 506.81}, {at: 1.65, value: 490.58}, {at: 1.666667, value: 476.51}, {at: 1.683333, value: 464.44}, {at: 1.7, value: 454.23}, {at: 1.716667, value: 445.72}, {at: 1.733333, value: 438.75}, {at: 1.75, value: 433.17}, {at: 1.766667, value: 428.82}, {at: 1.783333, value: 425.56}, {at: 1.8, value: 423.22}, {at: 1.816667, value: 421.65}, {at: 1.833333, value: 420.69}, {at: 1.85, value: 420.21}, {at: 1.866667, value: 420.03}, {at: 1.883333, value: 420}, {at: 2.033333, value: 420}, {at: 2.05, value: 396.36}, {at: 2.066667, value: 375.35}, {at: 2.083333, value: 356.81}, {at: 2.1, value: 340.58}, {at: 2.116667, value: 326.51}, {at: 2.133333, value: 314.44}, {at: 2.15, value: 304.23}, {at: 2.166667, value: 295.72}, {at: 2.183333, value: 288.75}, {at: 2.2, value: 283.17}, {at: 2.216667, value: 278.82}, {at: 2.233333, value: 275.56}, {at: 2.25, value: 273.22}, {at: 2.266667, value: 271.65}, {at: 2.283333, value: 270.69}, {at: 2.3, value: 270.21}, {at: 2.316667, value: 270.03}, {at: 2.333333, value: 270}, {at: 2.4, value: 270}, {at: 2.416667, value: 245.94}, {at: 2.433333, value: 224.6}, {at: 2.45, value: 205.82}, {at: 2.466667, value: 189.43}, {at: 2.483333, value: 175.28}, {at: 2.5, value: 163.19}, {at: 2.516667, value: 153.01}, {at: 2.533333, value: 144.56}, {at: 2.55, value: 137.7}, {at: 2.566667, value: 132.25}, {at: 2.583333, value: 128.05}, {at: 2.6, value: 124.95}, {at: 2.616667, value: 122.76}, {at: 2.633333, value: 121.34}, {at: 2.65, value: 120.51}, {at: 2.666667, value: 120.13}, {at: 2.683333, value: 120.01}, {at: 2.7, value: 120}, {at: 2.716667, value: 91.66}, {at: 2.733333, value: 67.13}, {at: 2.75, value: 46.15}, {at: 2.766667, value: 28.43}, {at: 2.783333, value: 13.69}, {at: 2.8, value: 1.6715}, {at: 2.816667, value: -7.9144}, {at: 2.833333, value: -15.34}, {at: 2.85, value: -20.88}, {at: 2.866667, value: -24.81}, {at: 2.883333, value: -27.41}, {at: 2.9, value: -28.96}, {at: 2.916667, value: -29.72}, {at: 2.933333, value: -29.97}, {at: 2.95, value: -30}, {at: 2.966667, value: -30}, {at: 2.983333, value: -63.25}, {at: 3, value: -91.18}, {at: 3.016667, value: -114.25}, {at: 3.033333, value: -132.94}, {at: 3.05, value: -147.7}, {at: 3.066667, value: -159}, {at: 3.083333, value: -167.3}, {at: 3.1, value: -173.06}, {at: 3.116667, value: -176.75}, {at: 3.133333, value: -178.82}, {at: 3.15, value: -179.75}, {at: 3.166667, value: -179.99}, {at: 3.183333, value: -180}, {at: 3.2, value: -219.03}, {at: 3.216667, value: -250.62}, {at: 3.233333, value: -275.56}, {at: 3.25, value: -294.64}, {at: 3.266667, value: -308.64}, {at: 3.283333, value: -318.35}, {at: 3.3, value: -324.56}, {at: 3.316667, value: -328.04}, {at: 3.333333, value: -329.59}, {at: 3.35, value: -329.99}, {at: 3.366667, value: -330}, {at: 3.383333, value: -375.62}, {at: 3.4, value: -410.9}, {at: 3.416667, value: -437.17}, {at: 3.433333, value: -455.77}, {at: 3.45, value: -468.01}, {at: 3.466667, value: -475.22}, {at: 3.483333, value: -478.74}, {at: 3.5, value: -479.89}, {at: 3.516667, value: -480}, {at: 3.533333, value: -533.01}, {at: 3.55, value: -571.78}, {at: 3.566667, value: -598.54}, {at: 3.583333, value: -615.51}, {at: 3.6, value: -624.92}, {at: 3.616667, value: -629}, {at: 3.633333, value: -629.98}, {at: 3.65, value: -630}, {at: 8.55, value: -630}]}
      />
    </Group>
    <Group id="bt0@clip">
      <Rect id="box" fill="#fff" h={640} off={true} w={820} x={560} y={540} />
      <Text
        id="bt0"
        align="center"
        color="{md.sys.color.on-primary-container}"
        font="flex"
        matte={ref("box")}
        opacity={[{at: 0.45, value: 0}, {at: 0.95, value: 1, ease: "out(2)"}, {at: 2.516667, value: 1}, {at: 2.566667, value: 0}]}
        size={30}
        text="Keep the title on one line"
        weight={500}
        x={729}
        y={[{at: 0, value: 780}, {at: 0.45, value: 780}, {at: 0.466667, value: 775.82}, {at: 0.483333, value: 771.83}, {at: 0.5, value: 768.04}, {at: 0.516667, value: 764.44}, {at: 0.533333, value: 761.02}, {at: 0.55, value: 757.78}, {at: 0.566667, value: 754.72}, {at: 0.583333, value: 751.83}, {at: 0.6, value: 749.1}, {at: 0.616667, value: 746.54}, {at: 0.633333, value: 744.13}, {at: 0.65, value: 741.87}, {at: 0.666667, value: 739.75}, {at: 0.683333, value: 737.78}, {at: 0.7, value: 735.94}, {at: 0.716667, value: 734.23}, {at: 0.733333, value: 732.65}, {at: 0.75, value: 731.2}, {at: 0.766667, value: 729.85}, {at: 0.783333, value: 728.62}, {at: 0.8, value: 727.5}, {at: 0.816667, value: 726.48}, {at: 0.833333, value: 725.55}, {at: 0.866667, value: 723.98}, {at: 0.9, value: 722.73}, {at: 0.916667, value: 722.22}, {at: 0.95, value: 721.4}, {at: 0.966667, value: 721.08}, {at: 1, value: 720.59}, {at: 1.033333, value: 720.28}, {at: 1.066667, value: 720.1}, {at: 1.083333, value: 696.41}, {at: 1.1, value: 675.37}, {at: 1.116667, value: 656.81}, {at: 1.133333, value: 640.58}, {at: 1.15, value: 626.51}, {at: 1.166667, value: 614.44}, {at: 1.183333, value: 604.23}, {at: 1.2, value: 595.72}, {at: 1.216667, value: 588.75}, {at: 1.233333, value: 583.17}, {at: 1.25, value: 578.82}, {at: 1.266667, value: 575.56}, {at: 1.283333, value: 573.22}, {at: 1.3, value: 571.65}, {at: 1.316667, value: 570.69}, {at: 1.333333, value: 570.21}, {at: 1.35, value: 570.03}, {at: 1.366667, value: 570}, {at: 1.583333, value: 570}, {at: 1.6, value: 546.36}, {at: 1.616667, value: 525.35}, {at: 1.633333, value: 506.81}, {at: 1.65, value: 490.58}, {at: 1.666667, value: 476.51}, {at: 1.683333, value: 464.44}, {at: 1.7, value: 454.23}, {at: 1.716667, value: 445.72}, {at: 1.733333, value: 438.75}, {at: 1.75, value: 433.17}, {at: 1.766667, value: 428.82}, {at: 1.783333, value: 425.56}, {at: 1.8, value: 423.22}, {at: 1.816667, value: 421.65}, {at: 1.833333, value: 420.69}, {at: 1.85, value: 420.21}, {at: 1.866667, value: 420.03}, {at: 1.883333, value: 420}, {at: 2.033333, value: 420}, {at: 2.05, value: 396.36}, {at: 2.066667, value: 375.35}, {at: 2.083333, value: 356.81}, {at: 2.1, value: 340.58}, {at: 2.116667, value: 326.51}, {at: 2.133333, value: 314.44}, {at: 2.15, value: 304.23}, {at: 2.166667, value: 295.72}, {at: 2.183333, value: 288.75}, {at: 2.2, value: 283.17}, {at: 2.216667, value: 278.82}, {at: 2.233333, value: 275.56}, {at: 2.25, value: 273.22}, {at: 2.266667, value: 271.65}, {at: 2.283333, value: 270.69}, {at: 2.3, value: 270.21}, {at: 2.316667, value: 270.03}, {at: 2.333333, value: 270}, {at: 2.4, value: 270}, {at: 2.416667, value: 245.94}, {at: 2.433333, value: 224.6}, {at: 2.45, value: 205.82}, {at: 2.466667, value: 189.43}, {at: 2.483333, value: 175.28}, {at: 2.5, value: 163.19}, {at: 2.516667, value: 153.01}, {at: 2.533333, value: 144.56}, {at: 2.55, value: 137.7}, {at: 2.566667, value: 132.25}, {at: 2.583333, value: 128.05}, {at: 2.6, value: 124.95}, {at: 2.616667, value: 122.76}, {at: 2.633333, value: 121.34}, {at: 2.65, value: 120.51}, {at: 2.666667, value: 120.13}, {at: 2.683333, value: 120.01}, {at: 2.7, value: 120}, {at: 2.716667, value: 91.66}, {at: 2.733333, value: 67.13}, {at: 2.75, value: 46.15}, {at: 2.766667, value: 28.43}, {at: 2.783333, value: 13.69}, {at: 2.8, value: 1.6715}, {at: 2.816667, value: -7.9144}, {at: 2.833333, value: -15.34}, {at: 2.85, value: -20.88}, {at: 2.866667, value: -24.81}, {at: 2.883333, value: -27.41}, {at: 2.9, value: -28.96}, {at: 2.916667, value: -29.72}, {at: 2.933333, value: -29.97}, {at: 2.95, value: -30}, {at: 2.966667, value: -30}, {at: 2.983333, value: -63.25}, {at: 3, value: -91.18}, {at: 3.016667, value: -114.25}, {at: 3.033333, value: -132.94}, {at: 3.05, value: -147.7}, {at: 3.066667, value: -159}, {at: 3.083333, value: -167.3}, {at: 3.1, value: -173.06}, {at: 3.116667, value: -176.75}, {at: 3.133333, value: -178.82}, {at: 3.15, value: -179.75}, {at: 3.166667, value: -179.99}, {at: 3.183333, value: -180}, {at: 3.2, value: -219.03}, {at: 3.216667, value: -250.62}, {at: 3.233333, value: -275.56}, {at: 3.25, value: -294.64}, {at: 3.266667, value: -308.64}, {at: 3.283333, value: -318.35}, {at: 3.3, value: -324.56}, {at: 3.316667, value: -328.04}, {at: 3.333333, value: -329.59}, {at: 3.35, value: -329.99}, {at: 3.366667, value: -330}, {at: 3.383333, value: -375.62}, {at: 3.4, value: -410.9}, {at: 3.416667, value: -437.17}, {at: 3.433333, value: -455.77}, {at: 3.45, value: -468.01}, {at: 3.466667, value: -475.22}, {at: 3.483333, value: -478.74}, {at: 3.5, value: -479.89}, {at: 3.516667, value: -480}, {at: 3.533333, value: -533.01}, {at: 3.55, value: -571.78}, {at: 3.566667, value: -598.54}, {at: 3.583333, value: -615.51}, {at: 3.6, value: -624.92}, {at: 3.616667, value: -629}, {at: 3.633333, value: -629.98}, {at: 3.65, value: -630}, {at: 8.55, value: -630}]}
      />
    </Group>
    <Group id="ai0@clip">
      <Rect id="box" fill="#fff" h={640} off={true} w={820} x={560} y={540} />
      <Text
        id="ai0"
        align="left"
        color="{md.sys.color.on-surface-variant}"
        font="flex"
        matte={ref("box")}
        opacity={[{at: 0.733333, value: 0}, {at: 1.233333, value: 1, ease: "out(2)"}, {at: 2.516667, value: 1}, {at: 2.566667, value: 0}]}
        size={27}
        text="Done, it's one line now."
        w={420}
        weight={400}
        x={404}
        y={[{at: 1.066667, value: 786}, {at: 1.366667, value: 636, ease: "outCubic"}, {at: 1.583333, value: 636}, {at: 1.883333, value: 486, ease: "outCubic"}, {at: 2.033333, value: 486}, {at: 2.333333, value: 336, ease: "outCubic"}, {at: 2.4, value: 336}, {at: 2.6944, value: 186, ease: "outCubic"}, {at: 2.7, value: 186}, {at: 2.9472, value: 36, ease: "outCubic"}, {at: 2.966667, value: 36}, {at: 3.174667, value: -114, ease: "outCubic"}, {at: 3.183333, value: -114}, {at: 3.357733, value: -264, ease: "outCubic"}, {at: 3.366667, value: -264}, {at: 3.513067, value: -414, ease: "outCubic"}, {at: 3.516667, value: -414}, {at: 3.639867, value: -564, ease: "outCubic"}]}
      />
    </Group>
    <Group id="b1@clip">
      <Rect id="box" fill="#fff" h={640} off={true} w={820} x={560} y={540} />
      <Rect
        id="b1"
        fill="{md.sys.color.primary-container}"
        h={76}
        matte={ref("box")}
        opacity={[{at: 1.066667, value: 0}, {at: 1.566667, value: 1, ease: "out(2)"}, {at: 2.833333, value: 1}, {at: 2.883333, value: 0}]}
        radius={28}
        w={394}
        x={729}
        y={[{at: 0, value: 780}, {at: 1.066667, value: 780}, {at: 1.083333, value: 775.82}, {at: 1.1, value: 771.83}, {at: 1.116667, value: 768.04}, {at: 1.133333, value: 764.44}, {at: 1.15, value: 761.02}, {at: 1.166667, value: 757.78}, {at: 1.183333, value: 754.72}, {at: 1.2, value: 751.83}, {at: 1.216667, value: 749.1}, {at: 1.233333, value: 746.54}, {at: 1.25, value: 744.13}, {at: 1.266667, value: 741.87}, {at: 1.283333, value: 739.75}, {at: 1.3, value: 737.78}, {at: 1.316667, value: 735.94}, {at: 1.333333, value: 734.23}, {at: 1.35, value: 732.65}, {at: 1.366667, value: 731.2}, {at: 1.383333, value: 729.85}, {at: 1.4, value: 728.62}, {at: 1.416667, value: 727.5}, {at: 1.433333, value: 726.48}, {at: 1.466667, value: 724.72}, {at: 1.5, value: 723.32}, {at: 1.533333, value: 722.22}, {at: 1.55, value: 721.78}, {at: 1.583333, value: 721.08}, {at: 1.6, value: 697.05}, {at: 1.616667, value: 675.76}, {at: 1.633333, value: 657.05}, {at: 1.65, value: 640.71}, {at: 1.666667, value: 626.57}, {at: 1.683333, value: 614.47}, {at: 1.7, value: 604.25}, {at: 1.716667, value: 595.72}, {at: 1.733333, value: 588.75}, {at: 1.75, value: 583.17}, {at: 1.766667, value: 578.82}, {at: 1.783333, value: 575.56}, {at: 1.8, value: 573.22}, {at: 1.816667, value: 571.65}, {at: 1.833333, value: 570.69}, {at: 1.85, value: 570.21}, {at: 1.866667, value: 570.03}, {at: 1.883333, value: 570}, {at: 2.033333, value: 570}, {at: 2.05, value: 546.36}, {at: 2.066667, value: 525.35}, {at: 2.083333, value: 506.81}, {at: 2.1, value: 490.58}, {at: 2.116667, value: 476.51}, {at: 2.133333, value: 464.44}, {at: 2.15, value: 454.23}, {at: 2.166667, value: 445.72}, {at: 2.183333, value: 438.75}, {at: 2.2, value: 433.17}, {at: 2.216667, value: 428.82}, {at: 2.233333, value: 425.56}, {at: 2.25, value: 423.22}, {at: 2.266667, value: 421.65}, {at: 2.283333, value: 420.69}, {at: 2.3, value: 420.21}, {at: 2.316667, value: 420.03}, {at: 2.333333, value: 420}, {at: 2.4, value: 420}, {at: 2.416667, value: 395.94}, {at: 2.433333, value: 374.6}, {at: 2.45, value: 355.82}, {at: 2.466667, value: 339.43}, {at: 2.483333, value: 325.28}, {at: 2.5, value: 313.19}, {at: 2.516667, value: 303.01}, {at: 2.533333, value: 294.56}, {at: 2.55, value: 287.7}, {at: 2.566667, value: 282.25}, {at: 2.583333, value: 278.05}, {at: 2.6, value: 274.95}, {at: 2.616667, value: 272.76}, {at: 2.633333, value: 271.34}, {at: 2.65, value: 270.51}, {at: 2.666667, value: 270.13}, {at: 2.683333, value: 270.01}, {at: 2.7, value: 270}, {at: 2.716667, value: 241.66}, {at: 2.733333, value: 217.13}, {at: 2.75, value: 196.15}, {at: 2.766667, value: 178.43}, {at: 2.783333, value: 163.69}, {at: 2.8, value: 151.67}, {at: 2.816667, value: 142.09}, {at: 2.833333, value: 134.66}, {at: 2.85, value: 129.12}, {at: 2.866667, value: 125.19}, {at: 2.883333, value: 122.59}, {at: 2.9, value: 121.04}, {at: 2.916667, value: 120.28}, {at: 2.933333, value: 120.03}, {at: 2.95, value: 120}, {at: 2.966667, value: 120}, {at: 2.983333, value: 86.75}, {at: 3, value: 58.82}, {at: 3.016667, value: 35.75}, {at: 3.033333, value: 17.06}, {at: 3.05, value: 2.2963}, {at: 3.066667, value: -9.0023}, {at: 3.083333, value: -17.3}, {at: 3.1, value: -23.06}, {at: 3.116667, value: -26.75}, {at: 3.133333, value: -28.82}, {at: 3.15, value: -29.75}, {at: 3.166667, value: -29.99}, {at: 3.183333, value: -30}, {at: 3.2, value: -69.03}, {at: 3.216667, value: -100.62}, {at: 3.233333, value: -125.56}, {at: 3.25, value: -144.64}, {at: 3.266667, value: -158.64}, {at: 3.283333, value: -168.35}, {at: 3.3, value: -174.56}, {at: 3.316667, value: -178.04}, {at: 3.333333, value: -179.59}, {at: 3.35, value: -179.99}, {at: 3.366667, value: -180}, {at: 3.383333, value: -225.62}, {at: 3.4, value: -260.9}, {at: 3.416667, value: -287.17}, {at: 3.433333, value: -305.77}, {at: 3.45, value: -318.01}, {at: 3.466667, value: -325.22}, {at: 3.483333, value: -328.74}, {at: 3.5, value: -329.89}, {at: 3.516667, value: -330}, {at: 3.533333, value: -383.01}, {at: 3.55, value: -421.78}, {at: 3.566667, value: -448.54}, {at: 3.583333, value: -465.51}, {at: 3.6, value: -474.92}, {at: 3.616667, value: -479}, {at: 3.633333, value: -479.98}, {at: 3.65, value: -480}, {at: 8.55, value: -480}]}
      />
    </Group>
    <Group id="bt1@clip">
      <Rect id="box" fill="#fff" h={640} off={true} w={820} x={560} y={540} />
      <Text
        id="bt1"
        align="center"
        color="{md.sys.color.on-primary-container}"
        font="flex"
        matte={ref("box")}
        opacity={[{at: 1.066667, value: 0}, {at: 1.566667, value: 1, ease: "out(2)"}, {at: 2.833333, value: 1}, {at: 2.883333, value: 0}]}
        size={30}
        text="Keep the title on one line"
        weight={500}
        x={729}
        y={[{at: 0, value: 780}, {at: 1.066667, value: 780}, {at: 1.083333, value: 775.82}, {at: 1.1, value: 771.83}, {at: 1.116667, value: 768.04}, {at: 1.133333, value: 764.44}, {at: 1.15, value: 761.02}, {at: 1.166667, value: 757.78}, {at: 1.183333, value: 754.72}, {at: 1.2, value: 751.83}, {at: 1.216667, value: 749.1}, {at: 1.233333, value: 746.54}, {at: 1.25, value: 744.13}, {at: 1.266667, value: 741.87}, {at: 1.283333, value: 739.75}, {at: 1.3, value: 737.78}, {at: 1.316667, value: 735.94}, {at: 1.333333, value: 734.23}, {at: 1.35, value: 732.65}, {at: 1.366667, value: 731.2}, {at: 1.383333, value: 729.85}, {at: 1.4, value: 728.62}, {at: 1.416667, value: 727.5}, {at: 1.433333, value: 726.48}, {at: 1.466667, value: 724.72}, {at: 1.5, value: 723.32}, {at: 1.533333, value: 722.22}, {at: 1.55, value: 721.78}, {at: 1.583333, value: 721.08}, {at: 1.6, value: 697.05}, {at: 1.616667, value: 675.76}, {at: 1.633333, value: 657.05}, {at: 1.65, value: 640.71}, {at: 1.666667, value: 626.57}, {at: 1.683333, value: 614.47}, {at: 1.7, value: 604.25}, {at: 1.716667, value: 595.72}, {at: 1.733333, value: 588.75}, {at: 1.75, value: 583.17}, {at: 1.766667, value: 578.82}, {at: 1.783333, value: 575.56}, {at: 1.8, value: 573.22}, {at: 1.816667, value: 571.65}, {at: 1.833333, value: 570.69}, {at: 1.85, value: 570.21}, {at: 1.866667, value: 570.03}, {at: 1.883333, value: 570}, {at: 2.033333, value: 570}, {at: 2.05, value: 546.36}, {at: 2.066667, value: 525.35}, {at: 2.083333, value: 506.81}, {at: 2.1, value: 490.58}, {at: 2.116667, value: 476.51}, {at: 2.133333, value: 464.44}, {at: 2.15, value: 454.23}, {at: 2.166667, value: 445.72}, {at: 2.183333, value: 438.75}, {at: 2.2, value: 433.17}, {at: 2.216667, value: 428.82}, {at: 2.233333, value: 425.56}, {at: 2.25, value: 423.22}, {at: 2.266667, value: 421.65}, {at: 2.283333, value: 420.69}, {at: 2.3, value: 420.21}, {at: 2.316667, value: 420.03}, {at: 2.333333, value: 420}, {at: 2.4, value: 420}, {at: 2.416667, value: 395.94}, {at: 2.433333, value: 374.6}, {at: 2.45, value: 355.82}, {at: 2.466667, value: 339.43}, {at: 2.483333, value: 325.28}, {at: 2.5, value: 313.19}, {at: 2.516667, value: 303.01}, {at: 2.533333, value: 294.56}, {at: 2.55, value: 287.7}, {at: 2.566667, value: 282.25}, {at: 2.583333, value: 278.05}, {at: 2.6, value: 274.95}, {at: 2.616667, value: 272.76}, {at: 2.633333, value: 271.34}, {at: 2.65, value: 270.51}, {at: 2.666667, value: 270.13}, {at: 2.683333, value: 270.01}, {at: 2.7, value: 270}, {at: 2.716667, value: 241.66}, {at: 2.733333, value: 217.13}, {at: 2.75, value: 196.15}, {at: 2.766667, value: 178.43}, {at: 2.783333, value: 163.69}, {at: 2.8, value: 151.67}, {at: 2.816667, value: 142.09}, {at: 2.833333, value: 134.66}, {at: 2.85, value: 129.12}, {at: 2.866667, value: 125.19}, {at: 2.883333, value: 122.59}, {at: 2.9, value: 121.04}, {at: 2.916667, value: 120.28}, {at: 2.933333, value: 120.03}, {at: 2.95, value: 120}, {at: 2.966667, value: 120}, {at: 2.983333, value: 86.75}, {at: 3, value: 58.82}, {at: 3.016667, value: 35.75}, {at: 3.033333, value: 17.06}, {at: 3.05, value: 2.2963}, {at: 3.066667, value: -9.0023}, {at: 3.083333, value: -17.3}, {at: 3.1, value: -23.06}, {at: 3.116667, value: -26.75}, {at: 3.133333, value: -28.82}, {at: 3.15, value: -29.75}, {at: 3.166667, value: -29.99}, {at: 3.183333, value: -30}, {at: 3.2, value: -69.03}, {at: 3.216667, value: -100.62}, {at: 3.233333, value: -125.56}, {at: 3.25, value: -144.64}, {at: 3.266667, value: -158.64}, {at: 3.283333, value: -168.35}, {at: 3.3, value: -174.56}, {at: 3.316667, value: -178.04}, {at: 3.333333, value: -179.59}, {at: 3.35, value: -179.99}, {at: 3.366667, value: -180}, {at: 3.383333, value: -225.62}, {at: 3.4, value: -260.9}, {at: 3.416667, value: -287.17}, {at: 3.433333, value: -305.77}, {at: 3.45, value: -318.01}, {at: 3.466667, value: -325.22}, {at: 3.483333, value: -328.74}, {at: 3.5, value: -329.89}, {at: 3.516667, value: -330}, {at: 3.533333, value: -383.01}, {at: 3.55, value: -421.78}, {at: 3.566667, value: -448.54}, {at: 3.583333, value: -465.51}, {at: 3.6, value: -474.92}, {at: 3.616667, value: -479}, {at: 3.633333, value: -479.98}, {at: 3.65, value: -480}, {at: 8.55, value: -480}]}
      />
    </Group>
    <Group id="ai1@clip">
      <Rect id="box" fill="#fff" h={640} off={true} w={820} x={560} y={540} />
      <Text
        id="ai1"
        align="left"
        color="{md.sys.color.on-surface-variant}"
        font="flex"
        matte={ref("box")}
        opacity={[{at: 1.3, value: 0}, {at: 1.8, value: 1, ease: "out(2)"}, {at: 2.833333, value: 1}, {at: 2.883333, value: 0}]}
        size={27}
        text="Done, it's one line now."
        w={420}
        weight={400}
        x={404}
        y={[{at: 1.583333, value: 786}, {at: 1.883333, value: 636, ease: "outCubic"}, {at: 2.033333, value: 636}, {at: 2.333333, value: 486, ease: "outCubic"}, {at: 2.4, value: 486}, {at: 2.6944, value: 336, ease: "outCubic"}, {at: 2.7, value: 336}, {at: 2.9472, value: 186, ease: "outCubic"}, {at: 2.966667, value: 186}, {at: 3.174667, value: 36, ease: "outCubic"}, {at: 3.183333, value: 36}, {at: 3.357733, value: -114, ease: "outCubic"}, {at: 3.366667, value: -114}, {at: 3.513067, value: -264, ease: "outCubic"}, {at: 3.516667, value: -264}, {at: 3.639867, value: -414, ease: "outCubic"}]}
      />
    </Group>
    <Group id="b2@clip">
      <Rect id="box" fill="#fff" h={640} off={true} w={820} x={560} y={540} />
      <Rect
        id="b2"
        fill="{md.sys.color.primary-container}"
        h={76}
        matte={ref("box")}
        opacity={[{at: 1.583333, value: 0}, {at: 2.083333, value: 1, ease: "out(2)"}, {at: 3.083333, value: 1}, {at: 3.133333, value: 0}]}
        radius={28}
        w={394}
        x={729}
        y={[{at: 0, value: 780}, {at: 1.583333, value: 780}, {at: 1.6, value: 775.82}, {at: 1.616667, value: 771.83}, {at: 1.633333, value: 768.04}, {at: 1.65, value: 764.44}, {at: 1.666667, value: 761.02}, {at: 1.683333, value: 757.78}, {at: 1.7, value: 754.72}, {at: 1.716667, value: 751.83}, {at: 1.733333, value: 749.1}, {at: 1.75, value: 746.54}, {at: 1.766667, value: 744.13}, {at: 1.783333, value: 741.87}, {at: 1.8, value: 739.75}, {at: 1.816667, value: 737.78}, {at: 1.833333, value: 735.94}, {at: 1.85, value: 734.23}, {at: 1.866667, value: 732.65}, {at: 1.883333, value: 731.2}, {at: 1.9, value: 729.85}, {at: 1.916667, value: 728.62}, {at: 1.933333, value: 727.5}, {at: 1.966667, value: 725.55}, {at: 2, value: 723.98}, {at: 2.033333, value: 722.73}, {at: 2.05, value: 698.24}, {at: 2.066667, value: 676.6}, {at: 2.083333, value: 657.62}, {at: 2.1, value: 641.08}, {at: 2.116667, value: 626.81}, {at: 2.133333, value: 614.62}, {at: 2.15, value: 604.33}, {at: 2.166667, value: 595.77}, {at: 2.183333, value: 588.77}, {at: 2.2, value: 583.18}, {at: 2.216667, value: 578.83}, {at: 2.233333, value: 575.56}, {at: 2.25, value: 573.22}, {at: 2.266667, value: 571.65}, {at: 2.283333, value: 570.69}, {at: 2.3, value: 570.21}, {at: 2.316667, value: 570.03}, {at: 2.333333, value: 570}, {at: 2.4, value: 570}, {at: 2.416667, value: 545.94}, {at: 2.433333, value: 524.6}, {at: 2.45, value: 505.82}, {at: 2.466667, value: 489.43}, {at: 2.483333, value: 475.28}, {at: 2.5, value: 463.19}, {at: 2.516667, value: 453.01}, {at: 2.533333, value: 444.56}, {at: 2.55, value: 437.7}, {at: 2.566667, value: 432.25}, {at: 2.583333, value: 428.05}, {at: 2.6, value: 424.95}, {at: 2.616667, value: 422.76}, {at: 2.633333, value: 421.34}, {at: 2.65, value: 420.51}, {at: 2.666667, value: 420.13}, {at: 2.683333, value: 420.01}, {at: 2.7, value: 420}, {at: 2.716667, value: 391.66}, {at: 2.733333, value: 367.13}, {at: 2.75, value: 346.15}, {at: 2.766667, value: 328.43}, {at: 2.783333, value: 313.69}, {at: 2.8, value: 301.67}, {at: 2.816667, value: 292.09}, {at: 2.833333, value: 284.66}, {at: 2.85, value: 279.12}, {at: 2.866667, value: 275.19}, {at: 2.883333, value: 272.59}, {at: 2.9, value: 271.04}, {at: 2.916667, value: 270.28}, {at: 2.933333, value: 270.03}, {at: 2.95, value: 270}, {at: 2.966667, value: 270}, {at: 2.983333, value: 236.75}, {at: 3, value: 208.82}, {at: 3.016667, value: 185.75}, {at: 3.033333, value: 167.06}, {at: 3.05, value: 152.3}, {at: 3.066667, value: 141}, {at: 3.083333, value: 132.7}, {at: 3.1, value: 126.94}, {at: 3.116667, value: 123.25}, {at: 3.133333, value: 121.18}, {at: 3.15, value: 120.25}, {at: 3.166667, value: 120.01}, {at: 3.183333, value: 120}, {at: 3.2, value: 80.97}, {at: 3.216667, value: 49.38}, {at: 3.233333, value: 24.44}, {at: 3.25, value: 5.3592}, {at: 3.266667, value: -8.6435}, {at: 3.283333, value: -18.35}, {at: 3.3, value: -24.56}, {at: 3.316667, value: -28.04}, {at: 3.333333, value: -29.59}, {at: 3.35, value: -29.99}, {at: 3.366667, value: -30}, {at: 3.383333, value: -75.62}, {at: 3.4, value: -110.9}, {at: 3.416667, value: -137.17}, {at: 3.433333, value: -155.77}, {at: 3.45, value: -168.01}, {at: 3.466667, value: -175.22}, {at: 3.483333, value: -178.74}, {at: 3.5, value: -179.89}, {at: 3.516667, value: -180}, {at: 3.533333, value: -233.01}, {at: 3.55, value: -271.78}, {at: 3.566667, value: -298.54}, {at: 3.583333, value: -315.51}, {at: 3.6, value: -324.92}, {at: 3.616667, value: -329}, {at: 3.633333, value: -329.98}, {at: 3.65, value: -330}, {at: 8.55, value: -330}]}
      />
    </Group>
    <Group id="bt2@clip">
      <Rect id="box" fill="#fff" h={640} off={true} w={820} x={560} y={540} />
      <Text
        id="bt2"
        align="center"
        color="{md.sys.color.on-primary-container}"
        font="flex"
        matte={ref("box")}
        opacity={[{at: 1.583333, value: 0}, {at: 2.083333, value: 1, ease: "out(2)"}, {at: 3.083333, value: 1}, {at: 3.133333, value: 0}]}
        size={30}
        text="Keep the title on one line"
        weight={500}
        x={729}
        y={[{at: 0, value: 780}, {at: 1.583333, value: 780}, {at: 1.6, value: 775.82}, {at: 1.616667, value: 771.83}, {at: 1.633333, value: 768.04}, {at: 1.65, value: 764.44}, {at: 1.666667, value: 761.02}, {at: 1.683333, value: 757.78}, {at: 1.7, value: 754.72}, {at: 1.716667, value: 751.83}, {at: 1.733333, value: 749.1}, {at: 1.75, value: 746.54}, {at: 1.766667, value: 744.13}, {at: 1.783333, value: 741.87}, {at: 1.8, value: 739.75}, {at: 1.816667, value: 737.78}, {at: 1.833333, value: 735.94}, {at: 1.85, value: 734.23}, {at: 1.866667, value: 732.65}, {at: 1.883333, value: 731.2}, {at: 1.9, value: 729.85}, {at: 1.916667, value: 728.62}, {at: 1.933333, value: 727.5}, {at: 1.966667, value: 725.55}, {at: 2, value: 723.98}, {at: 2.033333, value: 722.73}, {at: 2.05, value: 698.24}, {at: 2.066667, value: 676.6}, {at: 2.083333, value: 657.62}, {at: 2.1, value: 641.08}, {at: 2.116667, value: 626.81}, {at: 2.133333, value: 614.62}, {at: 2.15, value: 604.33}, {at: 2.166667, value: 595.77}, {at: 2.183333, value: 588.77}, {at: 2.2, value: 583.18}, {at: 2.216667, value: 578.83}, {at: 2.233333, value: 575.56}, {at: 2.25, value: 573.22}, {at: 2.266667, value: 571.65}, {at: 2.283333, value: 570.69}, {at: 2.3, value: 570.21}, {at: 2.316667, value: 570.03}, {at: 2.333333, value: 570}, {at: 2.4, value: 570}, {at: 2.416667, value: 545.94}, {at: 2.433333, value: 524.6}, {at: 2.45, value: 505.82}, {at: 2.466667, value: 489.43}, {at: 2.483333, value: 475.28}, {at: 2.5, value: 463.19}, {at: 2.516667, value: 453.01}, {at: 2.533333, value: 444.56}, {at: 2.55, value: 437.7}, {at: 2.566667, value: 432.25}, {at: 2.583333, value: 428.05}, {at: 2.6, value: 424.95}, {at: 2.616667, value: 422.76}, {at: 2.633333, value: 421.34}, {at: 2.65, value: 420.51}, {at: 2.666667, value: 420.13}, {at: 2.683333, value: 420.01}, {at: 2.7, value: 420}, {at: 2.716667, value: 391.66}, {at: 2.733333, value: 367.13}, {at: 2.75, value: 346.15}, {at: 2.766667, value: 328.43}, {at: 2.783333, value: 313.69}, {at: 2.8, value: 301.67}, {at: 2.816667, value: 292.09}, {at: 2.833333, value: 284.66}, {at: 2.85, value: 279.12}, {at: 2.866667, value: 275.19}, {at: 2.883333, value: 272.59}, {at: 2.9, value: 271.04}, {at: 2.916667, value: 270.28}, {at: 2.933333, value: 270.03}, {at: 2.95, value: 270}, {at: 2.966667, value: 270}, {at: 2.983333, value: 236.75}, {at: 3, value: 208.82}, {at: 3.016667, value: 185.75}, {at: 3.033333, value: 167.06}, {at: 3.05, value: 152.3}, {at: 3.066667, value: 141}, {at: 3.083333, value: 132.7}, {at: 3.1, value: 126.94}, {at: 3.116667, value: 123.25}, {at: 3.133333, value: 121.18}, {at: 3.15, value: 120.25}, {at: 3.166667, value: 120.01}, {at: 3.183333, value: 120}, {at: 3.2, value: 80.97}, {at: 3.216667, value: 49.38}, {at: 3.233333, value: 24.44}, {at: 3.25, value: 5.3592}, {at: 3.266667, value: -8.6435}, {at: 3.283333, value: -18.35}, {at: 3.3, value: -24.56}, {at: 3.316667, value: -28.04}, {at: 3.333333, value: -29.59}, {at: 3.35, value: -29.99}, {at: 3.366667, value: -30}, {at: 3.383333, value: -75.62}, {at: 3.4, value: -110.9}, {at: 3.416667, value: -137.17}, {at: 3.433333, value: -155.77}, {at: 3.45, value: -168.01}, {at: 3.466667, value: -175.22}, {at: 3.483333, value: -178.74}, {at: 3.5, value: -179.89}, {at: 3.516667, value: -180}, {at: 3.533333, value: -233.01}, {at: 3.55, value: -271.78}, {at: 3.566667, value: -298.54}, {at: 3.583333, value: -315.51}, {at: 3.6, value: -324.92}, {at: 3.616667, value: -329}, {at: 3.633333, value: -329.98}, {at: 3.65, value: -330}, {at: 8.55, value: -330}]}
      />
    </Group>
    <Group id="ai2@clip">
      <Rect id="box" fill="#fff" h={640} off={true} w={820} x={560} y={540} />
      <Text
        id="ai2"
        align="left"
        color="{md.sys.color.on-surface-variant}"
        font="flex"
        matte={ref("box")}
        opacity={[{at: 1.783333, value: 0}, {at: 2.283333, value: 1, ease: "out(2)"}, {at: 3.083333, value: 1}, {at: 3.133333, value: 0}]}
        size={27}
        text="Done, it's one line now."
        w={420}
        weight={400}
        x={404}
        y={[{at: 2.033333, value: 786}, {at: 2.333333, value: 636, ease: "outCubic"}, {at: 2.4, value: 636}, {at: 2.6944, value: 486, ease: "outCubic"}, {at: 2.7, value: 486}, {at: 2.9472, value: 336, ease: "outCubic"}, {at: 2.966667, value: 336}, {at: 3.174667, value: 186, ease: "outCubic"}, {at: 3.183333, value: 186}, {at: 3.357733, value: 36, ease: "outCubic"}, {at: 3.366667, value: 36}, {at: 3.513067, value: -114, ease: "outCubic"}, {at: 3.516667, value: -114}, {at: 3.639867, value: -264, ease: "outCubic"}]}
      />
    </Group>
    <Group id="b3@clip">
      <Rect id="box" fill="#fff" h={640} off={true} w={820} x={560} y={540} />
      <Rect
        id="b3"
        fill="{md.sys.color.primary-container}"
        h={76}
        matte={ref("box")}
        opacity={[{at: 2.033333, value: 0}, {at: 2.533333, value: 1, ease: "out(2)"}, {at: 3.3, value: 1}, {at: 3.35, value: 0}]}
        radius={28}
        w={394}
        x={729}
        y={[{at: 0, value: 780}, {at: 2.033333, value: 780}, {at: 2.05, value: 775.82}, {at: 2.066667, value: 771.83}, {at: 2.083333, value: 768.04}, {at: 2.1, value: 764.44}, {at: 2.116667, value: 761.02}, {at: 2.133333, value: 757.78}, {at: 2.15, value: 754.72}, {at: 2.166667, value: 751.83}, {at: 2.183333, value: 749.1}, {at: 2.2, value: 746.54}, {at: 2.216667, value: 744.13}, {at: 2.233333, value: 741.87}, {at: 2.25, value: 739.75}, {at: 2.266667, value: 737.78}, {at: 2.283333, value: 735.94}, {at: 2.3, value: 734.23}, {at: 2.316667, value: 732.65}, {at: 2.333333, value: 731.2}, {at: 2.35, value: 729.85}, {at: 2.366667, value: 728.62}, {at: 2.383333, value: 727.5}, {at: 2.4, value: 726.48}, {at: 2.416667, value: 700.6}, {at: 2.433333, value: 677.89}, {at: 2.45, value: 658.09}, {at: 2.466667, value: 640.97}, {at: 2.483333, value: 626.28}, {at: 2.5, value: 613.83}, {at: 2.516667, value: 603.4}, {at: 2.533333, value: 594.79}, {at: 2.55, value: 587.83}, {at: 2.566667, value: 582.32}, {at: 2.583333, value: 578.09}, {at: 2.6, value: 574.96}, {at: 2.616667, value: 572.77}, {at: 2.633333, value: 571.34}, {at: 2.65, value: 570.51}, {at: 2.666667, value: 570.13}, {at: 2.683333, value: 570.01}, {at: 2.7, value: 570}, {at: 2.716667, value: 541.66}, {at: 2.733333, value: 517.13}, {at: 2.75, value: 496.15}, {at: 2.766667, value: 478.43}, {at: 2.783333, value: 463.69}, {at: 2.8, value: 451.67}, {at: 2.816667, value: 442.09}, {at: 2.833333, value: 434.66}, {at: 2.85, value: 429.12}, {at: 2.866667, value: 425.19}, {at: 2.883333, value: 422.59}, {at: 2.9, value: 421.04}, {at: 2.916667, value: 420.28}, {at: 2.933333, value: 420.03}, {at: 2.95, value: 420}, {at: 2.966667, value: 420}, {at: 2.983333, value: 386.75}, {at: 3, value: 358.82}, {at: 3.016667, value: 335.75}, {at: 3.033333, value: 317.06}, {at: 3.05, value: 302.3}, {at: 3.066667, value: 291}, {at: 3.083333, value: 282.7}, {at: 3.1, value: 276.94}, {at: 3.116667, value: 273.25}, {at: 3.133333, value: 271.18}, {at: 3.15, value: 270.25}, {at: 3.166667, value: 270.01}, {at: 3.183333, value: 270}, {at: 3.2, value: 230.97}, {at: 3.216667, value: 199.38}, {at: 3.233333, value: 174.44}, {at: 3.25, value: 155.36}, {at: 3.266667, value: 141.36}, {at: 3.283333, value: 131.65}, {at: 3.3, value: 125.44}, {at: 3.316667, value: 121.96}, {at: 3.333333, value: 120.41}, {at: 3.35, value: 120.01}, {at: 3.366667, value: 120}, {at: 3.383333, value: 74.38}, {at: 3.4, value: 39.1}, {at: 3.416667, value: 12.83}, {at: 3.433333, value: -5.7681}, {at: 3.45, value: -18.01}, {at: 3.466667, value: -25.22}, {at: 3.483333, value: -28.74}, {at: 3.5, value: -29.89}, {at: 3.516667, value: -30}, {at: 3.533333, value: -83.01}, {at: 3.55, value: -121.78}, {at: 3.566667, value: -148.54}, {at: 3.583333, value: -165.51}, {at: 3.6, value: -174.92}, {at: 3.616667, value: -179}, {at: 3.633333, value: -179.98}, {at: 3.65, value: -180}, {at: 8.55, value: -180}]}
      />
    </Group>
    <Group id="bt3@clip">
      <Rect id="box" fill="#fff" h={640} off={true} w={820} x={560} y={540} />
      <Text
        id="bt3"
        align="center"
        color="{md.sys.color.on-primary-container}"
        font="flex"
        matte={ref("box")}
        opacity={[{at: 2.033333, value: 0}, {at: 2.533333, value: 1, ease: "out(2)"}, {at: 3.3, value: 1}, {at: 3.35, value: 0}]}
        size={30}
        text="Keep the title on one line"
        weight={500}
        x={729}
        y={[{at: 0, value: 780}, {at: 2.033333, value: 780}, {at: 2.05, value: 775.82}, {at: 2.066667, value: 771.83}, {at: 2.083333, value: 768.04}, {at: 2.1, value: 764.44}, {at: 2.116667, value: 761.02}, {at: 2.133333, value: 757.78}, {at: 2.15, value: 754.72}, {at: 2.166667, value: 751.83}, {at: 2.183333, value: 749.1}, {at: 2.2, value: 746.54}, {at: 2.216667, value: 744.13}, {at: 2.233333, value: 741.87}, {at: 2.25, value: 739.75}, {at: 2.266667, value: 737.78}, {at: 2.283333, value: 735.94}, {at: 2.3, value: 734.23}, {at: 2.316667, value: 732.65}, {at: 2.333333, value: 731.2}, {at: 2.35, value: 729.85}, {at: 2.366667, value: 728.62}, {at: 2.383333, value: 727.5}, {at: 2.4, value: 726.48}, {at: 2.416667, value: 700.6}, {at: 2.433333, value: 677.89}, {at: 2.45, value: 658.09}, {at: 2.466667, value: 640.97}, {at: 2.483333, value: 626.28}, {at: 2.5, value: 613.83}, {at: 2.516667, value: 603.4}, {at: 2.533333, value: 594.79}, {at: 2.55, value: 587.83}, {at: 2.566667, value: 582.32}, {at: 2.583333, value: 578.09}, {at: 2.6, value: 574.96}, {at: 2.616667, value: 572.77}, {at: 2.633333, value: 571.34}, {at: 2.65, value: 570.51}, {at: 2.666667, value: 570.13}, {at: 2.683333, value: 570.01}, {at: 2.7, value: 570}, {at: 2.716667, value: 541.66}, {at: 2.733333, value: 517.13}, {at: 2.75, value: 496.15}, {at: 2.766667, value: 478.43}, {at: 2.783333, value: 463.69}, {at: 2.8, value: 451.67}, {at: 2.816667, value: 442.09}, {at: 2.833333, value: 434.66}, {at: 2.85, value: 429.12}, {at: 2.866667, value: 425.19}, {at: 2.883333, value: 422.59}, {at: 2.9, value: 421.04}, {at: 2.916667, value: 420.28}, {at: 2.933333, value: 420.03}, {at: 2.95, value: 420}, {at: 2.966667, value: 420}, {at: 2.983333, value: 386.75}, {at: 3, value: 358.82}, {at: 3.016667, value: 335.75}, {at: 3.033333, value: 317.06}, {at: 3.05, value: 302.3}, {at: 3.066667, value: 291}, {at: 3.083333, value: 282.7}, {at: 3.1, value: 276.94}, {at: 3.116667, value: 273.25}, {at: 3.133333, value: 271.18}, {at: 3.15, value: 270.25}, {at: 3.166667, value: 270.01}, {at: 3.183333, value: 270}, {at: 3.2, value: 230.97}, {at: 3.216667, value: 199.38}, {at: 3.233333, value: 174.44}, {at: 3.25, value: 155.36}, {at: 3.266667, value: 141.36}, {at: 3.283333, value: 131.65}, {at: 3.3, value: 125.44}, {at: 3.316667, value: 121.96}, {at: 3.333333, value: 120.41}, {at: 3.35, value: 120.01}, {at: 3.366667, value: 120}, {at: 3.383333, value: 74.38}, {at: 3.4, value: 39.1}, {at: 3.416667, value: 12.83}, {at: 3.433333, value: -5.7681}, {at: 3.45, value: -18.01}, {at: 3.466667, value: -25.22}, {at: 3.483333, value: -28.74}, {at: 3.5, value: -29.89}, {at: 3.516667, value: -30}, {at: 3.533333, value: -83.01}, {at: 3.55, value: -121.78}, {at: 3.566667, value: -148.54}, {at: 3.583333, value: -165.51}, {at: 3.6, value: -174.92}, {at: 3.616667, value: -179}, {at: 3.633333, value: -179.98}, {at: 3.65, value: -180}, {at: 8.55, value: -180}]}
      />
    </Group>
    <Group id="ai3@clip">
      <Rect id="box" fill="#fff" h={640} off={true} w={820} x={560} y={540} />
      <Text
        id="ai3"
        align="left"
        color="{md.sys.color.on-surface-variant}"
        font="flex"
        matte={ref("box")}
        opacity={[{at: 2.2, value: 0}, {at: 2.7, value: 1, ease: "out(2)"}, {at: 3.3, value: 1}, {at: 3.35, value: 0}]}
        size={27}
        text="Done, it's one line now."
        w={420}
        weight={400}
        x={404}
        y={[{at: 2.4, value: 786}, {at: 2.6944, value: 636, ease: "outCubic"}, {at: 2.7, value: 636}, {at: 2.9472, value: 486, ease: "outCubic"}, {at: 2.966667, value: 486}, {at: 3.174667, value: 336, ease: "outCubic"}, {at: 3.183333, value: 336}, {at: 3.357733, value: 186, ease: "outCubic"}, {at: 3.366667, value: 186}, {at: 3.513067, value: 36, ease: "outCubic"}, {at: 3.516667, value: 36}, {at: 3.639867, value: -114, ease: "outCubic"}]}
      />
    </Group>
    <Group id="b4@clip">
      <Rect id="box" fill="#fff" h={640} off={true} w={820} x={560} y={540} />
      <Rect
        id="b4"
        fill="{md.sys.color.primary-container}"
        h={76}
        matte={ref("box")}
        opacity={[{at: 2.4, value: 0}, {at: 2.9, value: 1, ease: "out(2)"}, {at: 3.483333, value: 1}, {at: 3.533333, value: 0}]}
        radius={28}
        w={394}
        x={729}
        y={[{at: 0, value: 780}, {at: 2.4, value: 780}, {at: 2.416667, value: 775.82}, {at: 2.433333, value: 771.83}, {at: 2.45, value: 768.04}, {at: 2.466667, value: 764.44}, {at: 2.483333, value: 761.02}, {at: 2.5, value: 757.78}, {at: 2.516667, value: 754.72}, {at: 2.533333, value: 751.83}, {at: 2.55, value: 749.1}, {at: 2.566667, value: 746.54}, {at: 2.583333, value: 744.13}, {at: 2.6, value: 741.87}, {at: 2.616667, value: 739.75}, {at: 2.633333, value: 737.78}, {at: 2.65, value: 735.94}, {at: 2.666667, value: 734.23}, {at: 2.683333, value: 732.65}, {at: 2.7, value: 731.2}, {at: 2.716667, value: 699.65}, {at: 2.733333, value: 672.72}, {at: 2.75, value: 649.96}, {at: 2.766667, value: 630.95}, {at: 2.783333, value: 615.31}, {at: 2.8, value: 602.67}, {at: 2.816667, value: 592.67}, {at: 2.833333, value: 584.98}, {at: 2.85, value: 579.29}, {at: 2.866667, value: 575.26}, {at: 2.883333, value: 572.62}, {at: 2.9, value: 571.05}, {at: 2.916667, value: 570.28}, {at: 2.933333, value: 570.03}, {at: 2.95, value: 570}, {at: 2.966667, value: 570}, {at: 2.983333, value: 536.75}, {at: 3, value: 508.82}, {at: 3.016667, value: 485.75}, {at: 3.033333, value: 467.06}, {at: 3.05, value: 452.3}, {at: 3.066667, value: 441}, {at: 3.083333, value: 432.7}, {at: 3.1, value: 426.94}, {at: 3.116667, value: 423.25}, {at: 3.133333, value: 421.18}, {at: 3.15, value: 420.25}, {at: 3.166667, value: 420.01}, {at: 3.183333, value: 420}, {at: 3.2, value: 380.97}, {at: 3.216667, value: 349.38}, {at: 3.233333, value: 324.44}, {at: 3.25, value: 305.36}, {at: 3.266667, value: 291.36}, {at: 3.283333, value: 281.65}, {at: 3.3, value: 275.44}, {at: 3.316667, value: 271.96}, {at: 3.333333, value: 270.41}, {at: 3.35, value: 270.01}, {at: 3.366667, value: 270}, {at: 3.383333, value: 224.38}, {at: 3.4, value: 189.1}, {at: 3.416667, value: 162.83}, {at: 3.433333, value: 144.23}, {at: 3.45, value: 131.99}, {at: 3.466667, value: 124.78}, {at: 3.483333, value: 121.26}, {at: 3.5, value: 120.11}, {at: 3.516667, value: 120}, {at: 3.533333, value: 66.99}, {at: 3.55, value: 28.22}, {at: 3.566667, value: 1.4624}, {at: 3.583333, value: -15.51}, {at: 3.6, value: -24.92}, {at: 3.616667, value: -29}, {at: 3.633333, value: -29.98}, {at: 3.65, value: -30}, {at: 8.55, value: -30}]}
      />
    </Group>
    <Group id="bt4@clip">
      <Rect id="box" fill="#fff" h={640} off={true} w={820} x={560} y={540} />
      <Text
        id="bt4"
        align="center"
        color="{md.sys.color.on-primary-container}"
        font="flex"
        matte={ref("box")}
        opacity={[{at: 2.4, value: 0}, {at: 2.9, value: 1, ease: "out(2)"}, {at: 3.483333, value: 1}, {at: 3.533333, value: 0}]}
        size={30}
        text="Keep the title on one line"
        weight={500}
        x={729}
        y={[{at: 0, value: 780}, {at: 2.4, value: 780}, {at: 2.416667, value: 775.82}, {at: 2.433333, value: 771.83}, {at: 2.45, value: 768.04}, {at: 2.466667, value: 764.44}, {at: 2.483333, value: 761.02}, {at: 2.5, value: 757.78}, {at: 2.516667, value: 754.72}, {at: 2.533333, value: 751.83}, {at: 2.55, value: 749.1}, {at: 2.566667, value: 746.54}, {at: 2.583333, value: 744.13}, {at: 2.6, value: 741.87}, {at: 2.616667, value: 739.75}, {at: 2.633333, value: 737.78}, {at: 2.65, value: 735.94}, {at: 2.666667, value: 734.23}, {at: 2.683333, value: 732.65}, {at: 2.7, value: 731.2}, {at: 2.716667, value: 699.65}, {at: 2.733333, value: 672.72}, {at: 2.75, value: 649.96}, {at: 2.766667, value: 630.95}, {at: 2.783333, value: 615.31}, {at: 2.8, value: 602.67}, {at: 2.816667, value: 592.67}, {at: 2.833333, value: 584.98}, {at: 2.85, value: 579.29}, {at: 2.866667, value: 575.26}, {at: 2.883333, value: 572.62}, {at: 2.9, value: 571.05}, {at: 2.916667, value: 570.28}, {at: 2.933333, value: 570.03}, {at: 2.95, value: 570}, {at: 2.966667, value: 570}, {at: 2.983333, value: 536.75}, {at: 3, value: 508.82}, {at: 3.016667, value: 485.75}, {at: 3.033333, value: 467.06}, {at: 3.05, value: 452.3}, {at: 3.066667, value: 441}, {at: 3.083333, value: 432.7}, {at: 3.1, value: 426.94}, {at: 3.116667, value: 423.25}, {at: 3.133333, value: 421.18}, {at: 3.15, value: 420.25}, {at: 3.166667, value: 420.01}, {at: 3.183333, value: 420}, {at: 3.2, value: 380.97}, {at: 3.216667, value: 349.38}, {at: 3.233333, value: 324.44}, {at: 3.25, value: 305.36}, {at: 3.266667, value: 291.36}, {at: 3.283333, value: 281.65}, {at: 3.3, value: 275.44}, {at: 3.316667, value: 271.96}, {at: 3.333333, value: 270.41}, {at: 3.35, value: 270.01}, {at: 3.366667, value: 270}, {at: 3.383333, value: 224.38}, {at: 3.4, value: 189.1}, {at: 3.416667, value: 162.83}, {at: 3.433333, value: 144.23}, {at: 3.45, value: 131.99}, {at: 3.466667, value: 124.78}, {at: 3.483333, value: 121.26}, {at: 3.5, value: 120.11}, {at: 3.516667, value: 120}, {at: 3.533333, value: 66.99}, {at: 3.55, value: 28.22}, {at: 3.566667, value: 1.4624}, {at: 3.583333, value: -15.51}, {at: 3.6, value: -24.92}, {at: 3.616667, value: -29}, {at: 3.633333, value: -29.98}, {at: 3.65, value: -30}, {at: 8.55, value: -30}]}
      />
    </Group>
    <Group id="ai4@clip">
      <Rect id="box" fill="#fff" h={640} off={true} w={820} x={560} y={540} />
      <Text
        id="ai4"
        align="left"
        color="{md.sys.color.on-surface-variant}"
        font="flex"
        matte={ref("box")}
        opacity={[{at: 2.533333, value: 0}, {at: 3.033333, value: 1, ease: "out(2)"}, {at: 3.483333, value: 1}, {at: 3.533333, value: 0}]}
        size={27}
        text="Done, it's one line now."
        w={420}
        weight={400}
        x={404}
        y={[{at: 2.7, value: 786}, {at: 2.9472, value: 636, ease: "outCubic"}, {at: 2.966667, value: 636}, {at: 3.174667, value: 486, ease: "outCubic"}, {at: 3.183333, value: 486}, {at: 3.357733, value: 336, ease: "outCubic"}, {at: 3.366667, value: 336}, {at: 3.513067, value: 186, ease: "outCubic"}, {at: 3.516667, value: 186}, {at: 3.639867, value: 36, ease: "outCubic"}]}
      />
    </Group>
    <Group id="b5@clip">
      <Rect id="box" fill="#fff" h={640} off={true} w={820} x={560} y={540} />
      <Rect
        id="b5"
        fill="{md.sys.color.primary-container}"
        h={76}
        matte={ref("box")}
        opacity={[{at: 2.7, value: 0}, {at: 3.2, value: 1, ease: "out(2)"}, {at: 3.633333, value: 1}, {at: 3.683333, value: 0}]}
        radius={28}
        w={394}
        x={729}
        y={[{at: 0, value: 780}, {at: 2.7, value: 780}, {at: 2.716667, value: 775.82}, {at: 2.733333, value: 771.83}, {at: 2.75, value: 768.04}, {at: 2.766667, value: 764.44}, {at: 2.783333, value: 761.02}, {at: 2.8, value: 757.78}, {at: 2.816667, value: 754.72}, {at: 2.833333, value: 751.83}, {at: 2.85, value: 749.1}, {at: 2.866667, value: 746.54}, {at: 2.883333, value: 744.13}, {at: 2.9, value: 741.87}, {at: 2.916667, value: 739.75}, {at: 2.933333, value: 737.78}, {at: 2.95, value: 735.94}, {at: 2.966667, value: 734.23}, {at: 2.983333, value: 696.6}, {at: 3, value: 665.45}, {at: 3.016667, value: 640.07}, {at: 3.033333, value: 619.76}, {at: 3.05, value: 603.91}, {at: 3.066667, value: 591.9}, {at: 3.083333, value: 583.17}, {at: 3.1, value: 577.16}, {at: 3.116667, value: 573.34}, {at: 3.133333, value: 571.2}, {at: 3.15, value: 570.25}, {at: 3.166667, value: 570.01}, {at: 3.183333, value: 570}, {at: 3.2, value: 530.97}, {at: 3.216667, value: 499.38}, {at: 3.233333, value: 474.44}, {at: 3.25, value: 455.36}, {at: 3.266667, value: 441.36}, {at: 3.283333, value: 431.65}, {at: 3.3, value: 425.44}, {at: 3.316667, value: 421.96}, {at: 3.333333, value: 420.41}, {at: 3.35, value: 420.01}, {at: 3.366667, value: 420}, {at: 3.383333, value: 374.38}, {at: 3.4, value: 339.1}, {at: 3.416667, value: 312.83}, {at: 3.433333, value: 294.23}, {at: 3.45, value: 281.99}, {at: 3.466667, value: 274.78}, {at: 3.483333, value: 271.26}, {at: 3.5, value: 270.11}, {at: 3.516667, value: 270}, {at: 3.533333, value: 216.99}, {at: 3.55, value: 178.22}, {at: 3.566667, value: 151.46}, {at: 3.583333, value: 134.49}, {at: 3.6, value: 125.08}, {at: 3.616667, value: 121}, {at: 3.633333, value: 120.02}, {at: 3.65, value: 120}, {at: 8.55, value: 120}]}
      />
    </Group>
    <Group id="bt5@clip">
      <Rect id="box" fill="#fff" h={640} off={true} w={820} x={560} y={540} />
      <Text
        id="bt5"
        align="center"
        color="{md.sys.color.on-primary-container}"
        font="flex"
        matte={ref("box")}
        opacity={[{at: 2.7, value: 0}, {at: 3.2, value: 1, ease: "out(2)"}, {at: 3.633333, value: 1}, {at: 3.683333, value: 0}]}
        size={30}
        text="Keep the title on one line"
        weight={500}
        x={729}
        y={[{at: 0, value: 780}, {at: 2.7, value: 780}, {at: 2.716667, value: 775.82}, {at: 2.733333, value: 771.83}, {at: 2.75, value: 768.04}, {at: 2.766667, value: 764.44}, {at: 2.783333, value: 761.02}, {at: 2.8, value: 757.78}, {at: 2.816667, value: 754.72}, {at: 2.833333, value: 751.83}, {at: 2.85, value: 749.1}, {at: 2.866667, value: 746.54}, {at: 2.883333, value: 744.13}, {at: 2.9, value: 741.87}, {at: 2.916667, value: 739.75}, {at: 2.933333, value: 737.78}, {at: 2.95, value: 735.94}, {at: 2.966667, value: 734.23}, {at: 2.983333, value: 696.6}, {at: 3, value: 665.45}, {at: 3.016667, value: 640.07}, {at: 3.033333, value: 619.76}, {at: 3.05, value: 603.91}, {at: 3.066667, value: 591.9}, {at: 3.083333, value: 583.17}, {at: 3.1, value: 577.16}, {at: 3.116667, value: 573.34}, {at: 3.133333, value: 571.2}, {at: 3.15, value: 570.25}, {at: 3.166667, value: 570.01}, {at: 3.183333, value: 570}, {at: 3.2, value: 530.97}, {at: 3.216667, value: 499.38}, {at: 3.233333, value: 474.44}, {at: 3.25, value: 455.36}, {at: 3.266667, value: 441.36}, {at: 3.283333, value: 431.65}, {at: 3.3, value: 425.44}, {at: 3.316667, value: 421.96}, {at: 3.333333, value: 420.41}, {at: 3.35, value: 420.01}, {at: 3.366667, value: 420}, {at: 3.383333, value: 374.38}, {at: 3.4, value: 339.1}, {at: 3.416667, value: 312.83}, {at: 3.433333, value: 294.23}, {at: 3.45, value: 281.99}, {at: 3.466667, value: 274.78}, {at: 3.483333, value: 271.26}, {at: 3.5, value: 270.11}, {at: 3.516667, value: 270}, {at: 3.533333, value: 216.99}, {at: 3.55, value: 178.22}, {at: 3.566667, value: 151.46}, {at: 3.583333, value: 134.49}, {at: 3.6, value: 125.08}, {at: 3.616667, value: 121}, {at: 3.633333, value: 120.02}, {at: 3.65, value: 120}, {at: 8.55, value: 120}]}
      />
    </Group>
    <Group id="ai5@clip">
      <Rect id="box" fill="#fff" h={640} off={true} w={820} x={560} y={540} />
      <Text
        id="ai5"
        align="left"
        color="{md.sys.color.on-surface-variant}"
        font="flex"
        matte={ref("box")}
        opacity={[{at: 2.816667, value: 0}, {at: 3.316667, value: 1, ease: "out(2)"}, {at: 3.633333, value: 1}, {at: 3.683333, value: 0}]}
        size={27}
        text="Done, it's one line now."
        w={420}
        weight={400}
        x={404}
        y={[{at: 2.966667, value: 786}, {at: 3.174667, value: 636, ease: "outCubic"}, {at: 3.183333, value: 636}, {at: 3.357733, value: 486, ease: "outCubic"}, {at: 3.366667, value: 486}, {at: 3.513067, value: 336, ease: "outCubic"}, {at: 3.516667, value: 336}, {at: 3.639867, value: 186, ease: "outCubic"}]}
      />
    </Group>
    <Group id="b6@clip">
      <Rect id="box" fill="#fff" h={640} off={true} w={820} x={560} y={540} />
      <Rect
        id="b6"
        fill="{md.sys.color.primary-container}"
        h={76}
        matte={ref("box")}
        opacity={[{at: 2.966667, value: 0}, {at: 3.466667, value: 1, ease: "out(2)"}]}
        radius={28}
        w={394}
        x={729}
        y={[{at: 0, value: 780}, {at: 2.966667, value: 780}, {at: 2.983333, value: 775.82}, {at: 3, value: 771.83}, {at: 3.016667, value: 768.04}, {at: 3.033333, value: 764.44}, {at: 3.05, value: 761.02}, {at: 3.066667, value: 757.78}, {at: 3.083333, value: 754.72}, {at: 3.1, value: 751.83}, {at: 3.116667, value: 749.1}, {at: 3.133333, value: 746.54}, {at: 3.15, value: 744.13}, {at: 3.166667, value: 741.87}, {at: 3.183333, value: 739.75}, {at: 3.2, value: 694.13}, {at: 3.216667, value: 657.82}, {at: 3.233333, value: 629.61}, {at: 3.25, value: 608.34}, {at: 3.266667, value: 592.95}, {at: 3.283333, value: 582.41}, {at: 3.3, value: 575.75}, {at: 3.316667, value: 572.06}, {at: 3.333333, value: 570.43}, {at: 3.35, value: 570.01}, {at: 3.366667, value: 570}, {at: 3.383333, value: 524.38}, {at: 3.4, value: 489.1}, {at: 3.416667, value: 462.83}, {at: 3.433333, value: 444.23}, {at: 3.45, value: 431.99}, {at: 3.466667, value: 424.78}, {at: 3.483333, value: 421.26}, {at: 3.5, value: 420.11}, {at: 3.516667, value: 420}, {at: 3.533333, value: 366.99}, {at: 3.55, value: 328.22}, {at: 3.566667, value: 301.46}, {at: 3.583333, value: 284.49}, {at: 3.6, value: 275.08}, {at: 3.616667, value: 271}, {at: 3.633333, value: 270.02}, {at: 3.65, value: 270}, {at: 8.55, value: 270}]}
      />
    </Group>
    <Group id="bt6@clip">
      <Rect id="box" fill="#fff" h={640} off={true} w={820} x={560} y={540} />
      <Text
        id="bt6"
        align="center"
        color="{md.sys.color.on-primary-container}"
        font="flex"
        matte={ref("box")}
        opacity={[{at: 2.966667, value: 0}, {at: 3.466667, value: 1, ease: "out(2)"}, {at: 4.766667, value: 1}, {at: 5.266667, value: 0.4685, ease: "inOutSine"}]}
        size={30}
        text="Keep the title on one line"
        weight={500}
        x={729}
        y={[{at: 0, value: 780}, {at: 2.966667, value: 780}, {at: 2.983333, value: 775.82}, {at: 3, value: 771.83}, {at: 3.016667, value: 768.04}, {at: 3.033333, value: 764.44}, {at: 3.05, value: 761.02}, {at: 3.066667, value: 757.78}, {at: 3.083333, value: 754.72}, {at: 3.1, value: 751.83}, {at: 3.116667, value: 749.1}, {at: 3.133333, value: 746.54}, {at: 3.15, value: 744.13}, {at: 3.166667, value: 741.87}, {at: 3.183333, value: 739.75}, {at: 3.2, value: 694.13}, {at: 3.216667, value: 657.82}, {at: 3.233333, value: 629.61}, {at: 3.25, value: 608.34}, {at: 3.266667, value: 592.95}, {at: 3.283333, value: 582.41}, {at: 3.3, value: 575.75}, {at: 3.316667, value: 572.06}, {at: 3.333333, value: 570.43}, {at: 3.35, value: 570.01}, {at: 3.366667, value: 570}, {at: 3.383333, value: 524.38}, {at: 3.4, value: 489.1}, {at: 3.416667, value: 462.83}, {at: 3.433333, value: 444.23}, {at: 3.45, value: 431.99}, {at: 3.466667, value: 424.78}, {at: 3.483333, value: 421.26}, {at: 3.5, value: 420.11}, {at: 3.516667, value: 420}, {at: 3.533333, value: 366.99}, {at: 3.55, value: 328.22}, {at: 3.566667, value: 301.46}, {at: 3.583333, value: 284.49}, {at: 3.6, value: 275.08}, {at: 3.616667, value: 271}, {at: 3.633333, value: 270.02}, {at: 3.65, value: 270}, {at: 8.55, value: 270}]}
      />
    </Group>
    <Group id="ai6@clip">
      <Rect id="box" fill="#fff" h={640} off={true} w={820} x={560} y={540} />
      <Text
        id="ai6"
        align="left"
        color="{md.sys.color.on-surface-variant}"
        font="flex"
        matte={ref("box")}
        opacity={[{at: 3.066667, value: 0}, {at: 3.566667, value: 1, ease: "out(2)"}, {at: 4.766667, value: 1}, {at: 5.266667, value: 0.4054, ease: "inOutSine"}]}
        size={27}
        text="Done, it's one line now."
        w={420}
        weight={400}
        x={404}
        y={[{at: 3.183333, value: 786}, {at: 3.357733, value: 636, ease: "outCubic"}, {at: 3.366667, value: 636}, {at: 3.513067, value: 486, ease: "outCubic"}, {at: 3.516667, value: 486}, {at: 3.639867, value: 336, ease: "outCubic"}]}
      />
    </Group>
    <Group id="b7@clip">
      <Rect id="box" fill="#fff" h={640} off={true} w={820} x={560} y={540} />
      <Rect
        id="b7"
        fill="{md.sys.color.primary-container}"
        h={76}
        matte={ref("box")}
        opacity={[{at: 3.183333, value: 0}, {at: 3.683333, value: 1, ease: "out(2)"}]}
        radius={28}
        w={394}
        x={729}
        y={[{at: 0, value: 780}, {at: 3.183333, value: 780}, {at: 3.2, value: 775.82}, {at: 3.216667, value: 771.83}, {at: 3.233333, value: 768.04}, {at: 3.25, value: 764.44}, {at: 3.266667, value: 761.02}, {at: 3.283333, value: 757.78}, {at: 3.3, value: 754.72}, {at: 3.316667, value: 751.83}, {at: 3.333333, value: 749.1}, {at: 3.35, value: 746.54}, {at: 3.366667, value: 744.13}, {at: 3.383333, value: 689.6}, {at: 3.4, value: 648.2}, {at: 3.416667, value: 617.9}, {at: 3.433333, value: 596.81}, {at: 3.45, value: 583.13}, {at: 3.466667, value: 575.18}, {at: 3.483333, value: 571.35}, {at: 3.5, value: 570.11}, {at: 3.516667, value: 570}, {at: 3.533333, value: 516.99}, {at: 3.55, value: 478.22}, {at: 3.566667, value: 451.46}, {at: 3.583333, value: 434.49}, {at: 3.6, value: 425.08}, {at: 3.616667, value: 421}, {at: 3.633333, value: 420.02}, {at: 3.65, value: 420}, {at: 8.55, value: 420}]}
      />
    </Group>
    <Group id="bt7@clip">
      <Rect id="box" fill="#fff" h={640} off={true} w={820} x={560} y={540} />
      <Text
        id="bt7"
        align="center"
        color="{md.sys.color.on-primary-container}"
        font="flex"
        matte={ref("box")}
        opacity={[{at: 3.183333, value: 0}, {at: 3.683333, value: 1, ease: "out(2)"}, {at: 4.766667, value: 1}, {at: 5.266667, value: 0.4685, ease: "inOutSine"}]}
        size={30}
        text="Keep the title on one line"
        weight={500}
        x={729}
        y={[{at: 0, value: 780}, {at: 3.183333, value: 780}, {at: 3.2, value: 775.82}, {at: 3.216667, value: 771.83}, {at: 3.233333, value: 768.04}, {at: 3.25, value: 764.44}, {at: 3.266667, value: 761.02}, {at: 3.283333, value: 757.78}, {at: 3.3, value: 754.72}, {at: 3.316667, value: 751.83}, {at: 3.333333, value: 749.1}, {at: 3.35, value: 746.54}, {at: 3.366667, value: 744.13}, {at: 3.383333, value: 689.6}, {at: 3.4, value: 648.2}, {at: 3.416667, value: 617.9}, {at: 3.433333, value: 596.81}, {at: 3.45, value: 583.13}, {at: 3.466667, value: 575.18}, {at: 3.483333, value: 571.35}, {at: 3.5, value: 570.11}, {at: 3.516667, value: 570}, {at: 3.533333, value: 516.99}, {at: 3.55, value: 478.22}, {at: 3.566667, value: 451.46}, {at: 3.583333, value: 434.49}, {at: 3.6, value: 425.08}, {at: 3.616667, value: 421}, {at: 3.633333, value: 420.02}, {at: 3.65, value: 420}, {at: 8.55, value: 420}]}
      />
    </Group>
    <Group id="ai7@clip">
      <Rect id="box" fill="#fff" h={640} off={true} w={820} x={560} y={540} />
      <Text
        id="ai7"
        align="left"
        color="{md.sys.color.on-surface-variant}"
        font="flex"
        matte={ref("box")}
        opacity={[{at: 3.266667, value: 0}, {at: 3.766667, value: 1, ease: "out(2)"}, {at: 4.766667, value: 1}, {at: 5.266667, value: 0.4054, ease: "inOutSine"}]}
        size={27}
        text="Done, it's one line now."
        w={420}
        weight={400}
        x={404}
        y={[{at: 3.366667, value: 786}, {at: 3.513067, value: 636, ease: "outCubic"}, {at: 3.516667, value: 636}, {at: 3.639867, value: 486, ease: "outCubic"}]}
      />
    </Group>
    <Group id="b8@clip">
      <Rect id="box" fill="#fff" h={640} off={true} w={820} x={560} y={540} />
      <Rect
        id="b8"
        fill="{md.sys.color.primary-container}"
        h={76}
        matte={ref("box")}
        opacity={[{at: 3.366667, value: 0}, {at: 3.866667, value: 1, ease: "out(2)"}]}
        radius={28}
        w={394}
        x={729}
        y={[{at: 0, value: 780}, {at: 3.366667, value: 780}, {at: 3.383333, value: 775.82}, {at: 3.4, value: 771.83}, {at: 3.416667, value: 768.04}, {at: 3.433333, value: 764.44}, {at: 3.45, value: 761.02}, {at: 3.466667, value: 757.78}, {at: 3.483333, value: 754.72}, {at: 3.5, value: 751.83}, {at: 3.516667, value: 749.1}, {at: 3.533333, value: 684.15}, {at: 3.55, value: 637.58}, {at: 3.566667, value: 606.05}, {at: 3.583333, value: 586.4}, {at: 3.6, value: 575.69}, {at: 3.616667, value: 571.11}, {at: 3.633333, value: 570.02}, {at: 3.65, value: 570}, {at: 8.55, value: 570}]}
      />
    </Group>
    <Group id="bt8@clip">
      <Rect id="box" fill="#fff" h={640} off={true} w={820} x={560} y={540} />
      <Text
        id="bt8"
        align="center"
        color="{md.sys.color.on-primary-container}"
        font="flex"
        matte={ref("box")}
        opacity={[{at: 3.366667, value: 0}, {at: 3.866667, value: 1, ease: "out(2)"}, {at: 4.766667, value: 1}, {at: 5.266667, value: 0.4685, ease: "inOutSine"}]}
        size={30}
        text="Keep the title on one line"
        weight={500}
        x={729}
        y={[{at: 0, value: 780}, {at: 3.366667, value: 780}, {at: 3.383333, value: 775.82}, {at: 3.4, value: 771.83}, {at: 3.416667, value: 768.04}, {at: 3.433333, value: 764.44}, {at: 3.45, value: 761.02}, {at: 3.466667, value: 757.78}, {at: 3.483333, value: 754.72}, {at: 3.5, value: 751.83}, {at: 3.516667, value: 749.1}, {at: 3.533333, value: 684.15}, {at: 3.55, value: 637.58}, {at: 3.566667, value: 606.05}, {at: 3.583333, value: 586.4}, {at: 3.6, value: 575.69}, {at: 3.616667, value: 571.11}, {at: 3.633333, value: 570.02}, {at: 3.65, value: 570}, {at: 8.55, value: 570}]}
      />
    </Group>
    <Group id="ai8@clip">
      <Rect id="box" fill="#fff" h={640} off={true} w={820} x={560} y={540} />
      <Text
        id="ai8"
        align="left"
        color="{md.sys.color.on-surface-variant}"
        font="flex"
        matte={ref("box")}
        opacity={[{at: 3.433333, value: 0}, {at: 3.933333, value: 1, ease: "out(2)"}, {at: 4.766667, value: 1}, {at: 5.266667, value: 0.4054, ease: "inOutSine"}]}
        size={27}
        text="Done, it's one line now."
        w={420}
        weight={400}
        x={404}
        y={[{at: 3.516667, value: 786}, {at: 3.639867, value: 636, ease: "outCubic"}]}
      />
    </Group>
    <Group id="b9@clip">
      <Rect id="box" fill="#fff" h={640} off={true} w={820} x={560} y={540} />
      <Rect
        id="b9"
        fill="{md.sys.color.primary-container}"
        h={76}
        matte={ref("box")}
        opacity={[{at: 3.516667, value: 0}, {at: 4.016667, value: 1, ease: "out(2)"}]}
        radius={28}
        w={394}
        x={729}
        y={[{at: 3.516667, value: 780}, {at: 4.216667, value: 720, ease: "out(3)"}]}
      />
    </Group>
    <Group id="bt9@clip">
      <Rect id="box" fill="#fff" h={640} off={true} w={820} x={560} y={540} />
      <Text
        id="bt9"
        align="center"
        color="{md.sys.color.on-primary-container}"
        font="flex"
        matte={ref("box")}
        opacity={[{at: 3.516667, value: 0}, {at: 4.016667, value: 1, ease: "out(2)"}, {at: 4.766667, value: 1}, {at: 5.266667, value: 0.4685, ease: "inOutSine"}]}
        size={30}
        text="Keep the title on one line"
        weight={500}
        x={729}
        y={[{at: 3.516667, value: 780}, {at: 4.216667, value: 720, ease: "out(3)"}]}
      />
    </Group>
    <Group id="ai9@clip">
      <Rect id="box" fill="#fff" h={640} off={true} w={820} x={560} y={540} />
      <Text
        id="ai9"
        align="left"
        color="{md.sys.color.on-surface-variant}"
        font="flex"
        matte={ref("box")}
        opacity={[{at: 3.583333, value: 0}, {at: 4.083333, value: 1, ease: "out(2)"}, {at: 4.766667, value: 1}, {at: 5.266667, value: 0.4054, ease: "inOutSine"}]}
        size={27}
        text="Done, it's one line now."
        w={420}
        weight={400}
        x={404}
        y={786}
      />
    </Group>
    <Rect
      id="cnt"
      fill="{md.sys.color.secondary-container}"
      h={56}
      radius={9999}
      scale={[{at: 0.45, value: 0}, {at: 1.05, value: 1, ease: "outBack(1.4)"}]}
      w={128}
      x={870}
      y={150}
    />
    <Rect
      id="cnt-e"
      fill="{md.sys.color.error-container}"
      h={56}
      radius={9999}
      scale={[{at: 3.566667, value: 0}, {at: 4.166667, value: 1, ease: "outBack(1.4)"}]}
      w={128}
      x={870}
      y={150}
    />
    <Text
      id="ct0"
      align="center"
      color="{md.sys.color.on-secondary-container}"
      font="flex"
      opacity={[{at: 1.066667, value: 1}, {at: 1.116667, value: 0}]}
      scale={[{at: 0.45, value: 0}, {at: 1.05, value: 1, ease: "outBack(1.4)"}]}
      size={30}
      text="×1"
      weight={700}
      x={870}
      y={150}
    />
    <Text
      id="ct1"
      align="center"
      color="{md.sys.color.on-secondary-container}"
      font="flex"
      opacity={[{at: 1.583333, value: 1}, {at: 1.633333, value: 0}]}
      scale={[{at: 1.066667, value: 0}, {at: 1.666667, value: 1, ease: "outBack(1.4)"}]}
      size={30}
      text="×2"
      weight={700}
      x={870}
      y={150}
    />
    <Text
      id="ct2"
      align="center"
      color="{md.sys.color.on-secondary-container}"
      font="flex"
      opacity={[{at: 2.033333, value: 1}, {at: 2.083333, value: 0}]}
      scale={[{at: 1.583333, value: 0}, {at: 2.183333, value: 1, ease: "outBack(1.4)"}]}
      size={30}
      text="×3"
      weight={700}
      x={870}
      y={150}
    />
    <Text
      id="ct3"
      align="center"
      color="{md.sys.color.on-secondary-container}"
      font="flex"
      opacity={[{at: 2.4, value: 1}, {at: 2.45, value: 0}]}
      scale={[{at: 2.033333, value: 0}, {at: 2.633333, value: 1, ease: "outBack(1.4)"}]}
      size={30}
      text="×4"
      weight={700}
      x={870}
      y={150}
    />
    <Text
      id="ct4"
      align="center"
      color="{md.sys.color.on-secondary-container}"
      font="flex"
      opacity={[{at: 2.7, value: 1}, {at: 2.75, value: 0}]}
      scale={[{at: 2.4, value: 0}, {at: 3, value: 1, ease: "outBack(1.4)"}]}
      size={30}
      text="×5"
      weight={700}
      x={870}
      y={150}
    />
    <Text
      id="ct5"
      align="center"
      color="{md.sys.color.on-secondary-container}"
      font="flex"
      opacity={[{at: 2.966667, value: 1}, {at: 3.016667, value: 0}]}
      scale={[{at: 2.7, value: 0}, {at: 3.3, value: 1, ease: "outBack(1.4)"}]}
      size={30}
      text="×6"
      weight={700}
      x={870}
      y={150}
    />
    <Text
      id="ct6"
      align="center"
      color="{md.sys.color.on-secondary-container}"
      font="flex"
      opacity={[{at: 3.183333, value: 1}, {at: 3.233333, value: 0}]}
      scale={[{at: 2.966667, value: 0}, {at: 3.566667, value: 1, ease: "outBack(1.4)"}]}
      size={30}
      text="×7"
      weight={700}
      x={870}
      y={150}
    />
    <Text
      id="ct7"
      align="center"
      color="{md.sys.color.on-secondary-container}"
      font="flex"
      opacity={[{at: 3.366667, value: 1}, {at: 3.416667, value: 0}]}
      scale={[{at: 3.183333, value: 0}, {at: 3.783333, value: 1, ease: "outBack(1.4)"}]}
      size={30}
      text="×8"
      weight={700}
      x={870}
      y={150}
    />
    <Text
      id="ct8"
      align="center"
      color="{md.sys.color.on-secondary-container}"
      font="flex"
      opacity={[{at: 3.516667, value: 1}, {at: 3.566667, value: 0}]}
      scale={[{at: 3.366667, value: 0}, {at: 3.966667, value: 1, ease: "outBack(1.4)"}]}
      size={30}
      text="×9"
      weight={700}
      x={870}
      y={150}
    />
    <Text
      id="ct9"
      align="center"
      color="{md.sys.color.on-error-container}"
      font="flex"
      opacity={[{at: 4.766667, value: 1}, {at: 5.266667, value: 0.512, ease: "inOutSine"}]}
      scale={[{at: 3.516667, value: 0}, {at: 4.116667, value: 1, ease: "outBack(1.4)"}]}
      size={30}
      text="×10"
      weight={700}
      x={870}
      y={150}
    />
    <Rect
      id="strike"
      fill="{md.sys.color.error}"
      h={4}
      radius={2}
      w={[{at: 4.116667, value: 0}, {at: 4.478667, value: 358, spring: "{md.sys.motion.spring.expressive.spatial.fast}"}]}
      x={729}
      y={720}
    />
    <Rect
      id="in"
      fill="{md.sys.color.surface-container-high}"
      h={84}
      radius={9999}
      scale={[{at: 0.3, value: 0}, {at: 0.9, value: 1, ease: "outBack(1.4)"}]}
      w={660}
      x={520}
      y={920}
    />
    <Text
      id="in-ph"
      align="left"
      color="{md.sys.color.on-surface-variant}"
      font="flex"
      opacity={[{at: 0.35, value: 0}, {at: 0.85, value: 1, ease: "out(2)"}, {at: 4.766667, value: 1}, {at: 5.266667, value: 0.4054, ease: "inOutSine"}]}
      size={28}
      text="Say what to change"
      w={400}
      weight={400}
      x={420}
      y={920}
    />
    <Group id="send@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 0.01}, {at: 1.166667, value: 0.01}, {at: 1.183333, value: 0}, {at: 1.2, value: 100000}, {at: 8.55, value: 100000}]}
        off={true}
        w={[{at: 0, value: 0.01}, {at: 1.166667, value: 0.01}, {at: 1.183333, value: 0}, {at: 1.2, value: 100000}, {at: 8.55, value: 100000}]}
        x={[{at: 0, value: -99999}, {at: 1.183333, value: -99999}, {at: 1.2, value: 0}, {at: 8.55, value: 0}]}
        y={[{at: 0, value: -99999}, {at: 1.183333, value: -99999}, {at: 1.2, value: 0}, {at: 8.55, value: 0}]}
      />
      <Rect
        id="send"
        fill="{md.sys.color.primary}"
        h={72}
        matte={ref("box")}
        radius={9999}
        scale={[{at: 0, value: 0}, {at: 0.4, value: 0}, {at: 0.416667, value: 0.1178}, {at: 0.433333, value: 0.227}, {at: 0.45, value: 0.3278}, {at: 0.466667, value: 0.4916}, {at: 0.483333, value: 0.6718}, {at: 0.5, value: 0.801}, {at: 0.516667, value: 0.8781}, {at: 0.533333, value: 0.9187}, {at: 0.55, value: 0.9463}, {at: 0.566667, value: 0.9662}, {at: 0.583333, value: 0.9793}, {at: 0.6, value: 0.9878}, {at: 0.616667, value: 0.9933}, {at: 0.633333, value: 0.9965}, {at: 0.65, value: 0.9984}, {at: 0.683333, value: 0.9998}, {at: 1.066667, value: 1}, {at: 1.083333, value: 0.9933}, {at: 1.116667, value: 0.9703}, {at: 1.133333, value: 0.9621}, {at: 1.15, value: 0.9567}, {at: 1.166667, value: 0.9597}, {at: 1.2, value: 0.9799}, {at: 1.216667, value: 0.9879}, {at: 1.233333, value: 0.9933}, {at: 1.25, value: 0.9965}, {at: 1.266667, value: 0.9984}, {at: 1.316667, value: 1}, {at: 1.583333, value: 1}, {at: 1.6, value: 0.9933}, {at: 1.633333, value: 0.9703}, {at: 1.65, value: 0.9621}, {at: 1.666667, value: 0.9567}, {at: 1.683333, value: 0.9597}, {at: 1.716667, value: 0.9799}, {at: 1.733333, value: 0.9879}, {at: 1.75, value: 0.9933}, {at: 1.766667, value: 0.9965}, {at: 1.783333, value: 0.9984}, {at: 1.816667, value: 0.9998}, {at: 2.033333, value: 1}, {at: 2.05, value: 0.9933}, {at: 2.083333, value: 0.9703}, {at: 2.1, value: 0.9621}, {at: 2.116667, value: 0.9567}, {at: 2.133333, value: 0.9597}, {at: 2.166667, value: 0.9799}, {at: 2.183333, value: 0.9879}, {at: 2.2, value: 0.9933}, {at: 2.216667, value: 0.9965}, {at: 2.233333, value: 0.9984}, {at: 2.266667, value: 0.9998}, {at: 2.4, value: 1}, {at: 2.416667, value: 0.9933}, {at: 2.45, value: 0.9703}, {at: 2.466667, value: 0.9621}, {at: 2.483333, value: 0.9567}, {at: 2.5, value: 0.9597}, {at: 2.533333, value: 0.9799}, {at: 2.55, value: 0.9879}, {at: 2.566667, value: 0.9933}, {at: 2.583333, value: 0.9965}, {at: 2.616667, value: 0.9994}, {at: 2.7, value: 1.0001}, {at: 2.716667, value: 0.9933}, {at: 2.733333, value: 0.9813}, {at: 2.75, value: 0.9703}, {at: 2.766667, value: 0.9621}, {at: 2.783333, value: 0.9567}, {at: 2.8, value: 0.9597}, {at: 2.833333, value: 0.9799}, {at: 2.85, value: 0.9879}, {at: 2.866667, value: 0.9933}, {at: 2.883333, value: 0.9965}, {at: 2.9, value: 0.9984}, {at: 2.933333, value: 0.9998}, {at: 2.966667, value: 1.0001}, {at: 2.983333, value: 0.9934}, {at: 3, value: 0.9813}, {at: 3.016667, value: 0.9703}, {at: 3.033333, value: 0.9622}, {at: 3.05, value: 0.9567}, {at: 3.066667, value: 0.9597}, {at: 3.1, value: 0.9799}, {at: 3.116667, value: 0.9879}, {at: 3.133333, value: 0.9933}, {at: 3.15, value: 0.9965}, {at: 3.183333, value: 0.9994}, {at: 3.2, value: 0.9931}, {at: 3.233333, value: 0.9703}, {at: 3.25, value: 0.9622}, {at: 3.266667, value: 0.9567}, {at: 3.283333, value: 0.9597}, {at: 3.316667, value: 0.9799}, {at: 3.333333, value: 0.9879}, {at: 3.35, value: 0.9933}, {at: 3.366667, value: 0.9965}, {at: 3.383333, value: 0.9919}, {at: 3.416667, value: 0.9702}, {at: 3.433333, value: 0.9621}, {at: 3.45, value: 0.9567}, {at: 3.466667, value: 0.9597}, {at: 3.5, value: 0.9799}, {at: 3.516667, value: 0.9879}, {at: 3.533333, value: 0.9875}, {at: 3.55, value: 0.9791}, {at: 3.566667, value: 0.9697}, {at: 3.583333, value: 0.962}, {at: 3.6, value: 0.9567}, {at: 3.616667, value: 0.9597}, {at: 3.65, value: 0.9799}, {at: 3.666667, value: 0.9879}, {at: 3.683333, value: 0.9933}, {at: 3.7, value: 0.9965}, {at: 3.716667, value: 0.9984}, {at: 3.766667, value: 1}, {at: 4.133333, value: 1}, {at: 8.55, value: 1}]}
        w={72}
        x={894}
        y={920}
      />
    </Group>
    <Layer id="send-i" opacity={[{at: 1.25, value: 0}, {at: 1.75, value: 1, ease: "out(2)"}]} x={894} y={920}>
      <Path
        id="path"
        d="M15 25 V5 M6 13 L15 5 L24 13"
        stroke="{md.sys.color.on-primary}"
        strokeWidth={4}
        x={-15}
        y={-15}
      />
      <Draw id="send-i-draw" in={[ref("path")]} />
      <Output id="send-i-out" in={ref("send-i-draw")} />
    </Layer>
    <Rect
      id="stage"
      fill="{md.sys.color.surface-container-high}"
      h={500}
      opacity={[{at: 0.2, value: 0}, {at: 0.433, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}"}]}
      radius={32}
      scale={[{at: 0.2, value: 0.85}, {at: 0.637, value: 1, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      w={820}
      x={1420}
      y={540}
    />
    <Rect
      id="frame"
      fill="{md.sys.color.surface-container-lowest}"
      h={440}
      opacity={[{at: 0.3, value: 0}, {at: 0.533, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}"}]}
      radius={22}
      scale={[{at: 0.3, value: 0.85}, {at: 0.737, value: 1, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      w={760}
      x={1420}
      y={540}
    />
    <Rect
      id="lg"
      fill="{md.sys.color.primary-container}"
      h={120}
      radius={30}
      scale={[{at: 0.4, value: 0}, {at: 1, value: 1, ease: "outBack(1.4)"}]}
      w={120}
      x={1160}
      y={540}
    />
    <Text
      id="t2"
      align="left"
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 0, value: 0}, {at: 0.5, value: 0}, {at: 0.516667, value: 0.1195}, {at: 0.55, value: 0.3231}, {at: 0.583333, value: 0.486}, {at: 0.616667, value: 0.6147}, {at: 0.633333, value: 0.6683}, {at: 0.666667, value: 0.7571}, {at: 0.7, value: 0.8252}, {at: 0.733333, value: 0.8769}, {at: 0.75, value: 0.7448}, {at: 0.766667, value: 0.5392}, {at: 0.783333, value: 0.2374}, {at: 0.8, value: 0}, {at: 1.066667, value: 0}, {at: 1.116667, value: 0.9408}, {at: 1.133333, value: 1}, {at: 1.3, value: 1}, {at: 1.35, value: 0.2872}, {at: 1.366667, value: 0}, {at: 1.583333, value: 0}, {at: 1.633333, value: 0.9408}, {at: 1.65, value: 1}, {at: 1.783333, value: 1}, {at: 1.833333, value: 0.2872}, {at: 1.85, value: 0}, {at: 2.033333, value: 0}, {at: 2.083333, value: 0.9408}, {at: 2.1, value: 1}, {at: 2.2, value: 1}, {at: 2.25, value: 0.2872}, {at: 2.266667, value: 0}, {at: 2.4, value: 0}, {at: 2.45, value: 0.9408}, {at: 2.466667, value: 1}, {at: 2.533333, value: 1}, {at: 2.583333, value: 0.2872}, {at: 2.6, value: 0}, {at: 2.7, value: 0}, {at: 2.75, value: 0.9408}, {at: 2.766667, value: 1}, {at: 2.816667, value: 1}, {at: 2.866667, value: 0.2872}, {at: 2.883333, value: 0}, {at: 2.966667, value: 0}, {at: 3.016667, value: 0.9408}, {at: 3.033333, value: 1}, {at: 3.066667, value: 1}, {at: 3.116667, value: 0.2872}, {at: 3.133333, value: 0}, {at: 3.183333, value: 0}, {at: 3.233333, value: 0.9408}, {at: 3.25, value: 1}, {at: 3.266667, value: 1}, {at: 3.316667, value: 0.2872}, {at: 3.333333, value: 0}, {at: 3.366667, value: 0}, {at: 3.416667, value: 0.9408}, {at: 3.433333, value: 1}, {at: 3.483333, value: 0.2872}, {at: 3.5, value: 0}, {at: 3.516667, value: 0}, {at: 3.566667, value: 0.9408}, {at: 3.583333, value: 1}, {at: 3.633333, value: 0.2872}, {at: 3.65, value: 0}, {at: 4.066667, value: 0}, {at: 4.116667, value: 0.9408}, {at: 4.133333, value: 1}, {at: 4.766667, value: 1}, {at: 4.8, value: 0.998}, {at: 4.833333, value: 0.9918}, {at: 4.866667, value: 0.9804}, {at: 4.9, value: 0.9626}, {at: 4.933333, value: 0.937}, {at: 4.966667, value: 0.9023}, {at: 5.083333, value: 0.7133}, {at: 5.116667, value: 0.6496}, {at: 5.15, value: 0.5894}, {at: 5.183333, value: 0.5382}, {at: 5.216667, value: 0.5008}, {at: 5.25, value: 0.4811}, {at: 5.266667, value: 0.4786}, {at: 8.55, value: 0.4786}]}
      size={44}
      text="Your taste, remembered"
      w={300}
      weight={700}
      wrap={true}
      x={1400}
      y={540}
    />
    <Text
      id="t1"
      align="left"
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 0.733333, value: 0}, {at: 0.793333, value: 1}, {at: 1.066667, value: 1}, {at: 1.126667, value: 0}, {at: 1.3, value: 0}, {at: 1.36, value: 1}, {at: 1.583333, value: 1}, {at: 1.643333, value: 0}, {at: 1.783333, value: 0}, {at: 1.843333, value: 1}, {at: 2.033333, value: 1}, {at: 2.093333, value: 0}, {at: 2.2, value: 0}, {at: 2.26, value: 1}, {at: 2.4, value: 1}, {at: 2.46, value: 0}, {at: 2.533333, value: 0}, {at: 2.593333, value: 1}, {at: 2.7, value: 1}, {at: 2.76, value: 0}, {at: 2.816667, value: 0}, {at: 2.876667, value: 1}, {at: 2.966667, value: 1}, {at: 3.026667, value: 0}, {at: 3.066667, value: 0}, {at: 3.126667, value: 1}, {at: 3.183333, value: 1}, {at: 3.243333, value: 0}, {at: 3.266667, value: 0}, {at: 3.326667, value: 1}, {at: 3.366667, value: 1}, {at: 3.426667, value: 0}, {at: 3.433333, value: 0}, {at: 3.493333, value: 1}, {at: 3.516667, value: 1}, {at: 3.576667, value: 0}, {at: 3.583333, value: 0}, {at: 3.643333, value: 1}, {at: 4.066667, value: 1}, {at: 4.126667, value: 0}]}
      size={44}
      text="Your taste, remembered"
      w={560}
      weight={700}
      x={1530}
      y={540}
    />
    <Rect
      id="scrim"
      fill="{md.sys.color.scrim}"
      h={1080}
      opacity={[{at: 4.766667, value: 0}, {at: 5.366667, value: 0.4295, ease: "inOutSine"}, {at: 7.9, value: 0.4295}, {at: 8.25, value: 0}]}
      w={1920}
      x={960}
      y={540}
    />
    <Rect
      id="card"
      fill="{md.sys.color.surface-bright}"
      h={580}
      radius={44}
      rotate={[{at: 4.766667, value: -9}, {at: 5.766667, value: 0, ease: "inOutCubic"}]}
      w={1320}
      x={960}
      y={[{at: 4.766667, value: 1500}, {at: 5.616667, value: 540, ease: "inOutCubic"}]}
    />
    <Group id="stamp@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 100000}, {at: 7.9, value: 100000}, {at: 7.916667, value: 0.01}, {at: 8.55, value: 0.01}]}
        off={true}
        w={[{at: 0, value: 100000}, {at: 7.9, value: 100000}, {at: 7.916667, value: 0.01}, {at: 8.55, value: 0.01}]}
        x={[{at: 0, value: 0}, {at: 7.9, value: 0}, {at: 7.916667, value: -99999}, {at: 8.55, value: -99999}]}
        y={[{at: 0, value: 0}, {at: 7.9, value: 0}, {at: 7.916667, value: -99999}, {at: 8.55, value: -99999}]}
      />
      <ElPanelRepeatStampClipShown id="stamp@clip-shown" matte={ref("box")} />
    </Group>
    <Rect
      id="hl"
      fill="{md.sys.color.primary}"
      h={108}
      opacity={0.409}
      radius={26}
      w={[{at: 6.716667, value: 0}, {at: 7.078667, value: 241.13, spring: "{md.sys.motion.spring.expressive.spatial.fast}"}]}
      x={937.82}
      y={590}
    />
    <Text
      id="q1"
      align="center"
      color="{md.sys.color.on-surface-variant}"
      font="flex"
      size={54}
      split="chars"
      stagger={0.025}
      text="You keep telling the AI the same thing."
      unitBlur={[{at: 5.566667, value: 10}, {at: 6.491667, value: 0, spring: {stiffness: 100, damping: 1}}]}
      unitOpacity={[{at: 5.566667, value: 0}, {at: 6.491667, value: 1, spring: {stiffness: 100, damping: 1}}]}
      unitY={[{at: 5.566667, value: 14}, {at: 6.491667, value: 0, spring: {stiffness: 100, damping: 1}}]}
      weight={500}
      x={960}
      y={450}
    />
    <Text
      id="q2"
      align="center"
      color="{md.sys.color.on-surface}"
      font="flex"
      size={84}
      split="chars"
      stagger={0.035}
      text="Does your taste ever stick?"
      unitBlur={[{at: 6.066667, value: 10}, {at: 6.991667, value: 0, spring: {stiffness: 100, damping: 1}}]}
      unitOpacity={[{at: 6.066667, value: 0}, {at: 6.991667, value: 1, spring: {stiffness: 100, damping: 1}}]}
      unitY={[{at: 6.066667, value: 14}, {at: 6.991667, value: 0, spring: {stiffness: 100, damping: 1}}]}
      weight={800}
      x={960}
      y={590}
    />
    <Layer id="ul" opacity={[{at: 6.966667, value: 0}, {at: 6.996667, value: 1}]} x={1375.8} y={654}>
      <Path
        id="path"
        d="M4 15 C30 4 50 25 76 14 S122 4 148 14 S182 22 196 11"
        stroke="{md.sys.color.primary}"
        strokeWidth={7}
        trimEnd={[{at: 6.966667, value: 0}, {at: 7.416667, value: 1, ease: "inOutCubic"}]}
        x={-100}
        y={-13}
      />
      <Draw id="ul-draw" in={[ref("path")]} />
      <Output id="ul-out" in={ref("ul-draw")} />
    </Layer>
  </Composition>
);
