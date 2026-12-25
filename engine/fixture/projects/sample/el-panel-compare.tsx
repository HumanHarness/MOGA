// Converted by engine/convert.ts from examples/sample, composition "el-panel-compare". Do not edit; edit the source and convert again.
import ElPanelCompareAftM from "./el-panel-compare/aft-m.tsx";

export default (
  <Composition
    id="el-panel-compare"
    background="transparent"
    duration={6}
    fps={60}
    height={1080}
    seed="classic-blue"
    variant="tonal-spot"
    width={1920}
  >
    <Rect
      id="bef"
      fill="{md.sys.color.surface-container-high}"
      h={430}
      opacity={[{at: 0.1, value: 0}, {at: 0.333, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}"}]}
      radius={28}
      scale={[{at: 0.1, value: 0.85}, {at: 0.537, value: 1, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      w={760}
      x={[{at: 3.3, value: 520}, {at: 4, value: 960, ease: "inOutCubic"}]}
      y={420}
    />
    <Rect
      id="bef-m"
      fill="{md.sys.color.outline-variant}"
      h={150}
      opacity={[{at: 0.3, value: 0}, {at: 0.8, value: 1, ease: "out(2)"}]}
      radius={12}
      w={150}
      x={[{at: 3.3, value: 320}, {at: 4, value: 760, ease: "inOutCubic"}]}
      y={420}
    />
    <Rect
      id="bef-a"
      fill="{md.sys.color.outline}"
      h={30}
      radius={9999}
      w={[{at: 0.4, value: 0}, {at: 0.762, value: 340, spring: "{md.sys.motion.spring.expressive.spatial.fast}"}]}
      x={[{at: 3.3, value: 630}, {at: 4, value: 1070, ease: "inOutCubic"}]}
      y={380}
    />
    <Rect
      id="bef-b"
      fill="{md.sys.color.outline-variant}"
      h={22}
      radius={9999}
      w={[{at: 0.466667, value: 0}, {at: 0.828667, value: 260, spring: "{md.sys.motion.spring.expressive.spatial.fast}"}]}
      x={[{at: 3.3, value: 590}, {at: 4, value: 1030, ease: "inOutCubic"}]}
      y={450}
    />
    <Group id="aft@clip">
      <Rect
        id="box"
        fill="#fff"
        h={440}
        off={true}
        radius={28}
        w={[{at: 0, value: 1140}, {at: 4, value: 1140}, {at: 4.016667, value: 380}, {at: 4.2, value: 380}, {at: 4.233333, value: 380.07}, {at: 4.25, value: 380.23}, {at: 4.266667, value: 380.56}, {at: 4.283333, value: 381.09}, {at: 4.3, value: 381.88}, {at: 4.316667, value: 382.98}, {at: 4.333333, value: 384.44}, {at: 4.35, value: 386.33}, {at: 4.366667, value: 388.68}, {at: 4.383333, value: 391.55}, {at: 4.4, value: 395}, {at: 4.416667, value: 399.07}, {at: 4.433333, value: 403.82}, {at: 4.45, value: 409.3}, {at: 4.466667, value: 415.56}, {at: 4.483333, value: 422.65}, {at: 4.5, value: 430.62}, {at: 4.516667, value: 439.54}, {at: 4.533333, value: 449.44}, {at: 4.55, value: 460.39}, {at: 4.566667, value: 472.43}, {at: 4.583333, value: 485.62}, {at: 4.616667, value: 514.38}, {at: 4.633333, value: 527.57}, {at: 4.65, value: 539.61}, {at: 4.666667, value: 550.56}, {at: 4.683333, value: 560.46}, {at: 4.7, value: 569.38}, {at: 4.716667, value: 577.35}, {at: 4.733333, value: 584.44}, {at: 4.75, value: 590.7}, {at: 4.766667, value: 596.18}, {at: 4.783333, value: 600.93}, {at: 4.8, value: 605}, {at: 4.816667, value: 608.45}, {at: 4.833333, value: 611.32}, {at: 4.85, value: 613.67}, {at: 4.866667, value: 615.56}, {at: 4.883333, value: 617.02}, {at: 4.9, value: 618.13}, {at: 4.916667, value: 618.91}, {at: 4.933333, value: 619.44}, {at: 4.95, value: 619.77}, {at: 4.966667, value: 619.93}, {at: 4.983333, value: 619.99}, {at: 5.016667, value: 619.98}, {at: 5.033333, value: 619.86}, {at: 5.05, value: 619.53}, {at: 5.066667, value: 618.89}, {at: 5.083333, value: 617.83}, {at: 5.1, value: 616.25}, {at: 5.116667, value: 614.05}, {at: 5.133333, value: 611.11}, {at: 5.15, value: 607.34}, {at: 5.166667, value: 602.64}, {at: 5.183333, value: 596.89}, {at: 5.2, value: 590}, {at: 5.216667, value: 581.86}, {at: 5.233333, value: 572.36}, {at: 5.25, value: 561.41}, {at: 5.266667, value: 548.89}, {at: 5.283333, value: 534.7}, {at: 5.3, value: 518.75}, {at: 5.316667, value: 500.92}, {at: 5.333333, value: 481.11}, {at: 5.35, value: 459.22}, {at: 5.366667, value: 435.14}, {at: 5.383333, value: 408.77}, {at: 5.416667, value: 351.23}, {at: 5.433333, value: 324.86}, {at: 5.45, value: 300.78}, {at: 5.466667, value: 278.89}, {at: 5.483333, value: 259.08}, {at: 5.5, value: 241.25}, {at: 5.516667, value: 225.3}, {at: 5.533333, value: 211.11}, {at: 5.55, value: 198.59}, {at: 5.566667, value: 187.64}, {at: 5.583333, value: 178.14}, {at: 5.6, value: 170}, {at: 5.616667, value: 163.11}, {at: 5.633333, value: 157.36}, {at: 5.65, value: 152.66}, {at: 5.666667, value: 148.89}, {at: 5.683333, value: 145.95}, {at: 5.7, value: 143.75}, {at: 5.716667, value: 142.17}, {at: 5.733333, value: 141.11}, {at: 5.75, value: 140.47}, {at: 5.766667, value: 140.14}, {at: 5.783333, value: 140.02}, {at: 5.8, value: 140}, {at: 5.983333, value: 140}]}
        x={[{at: 0, value: 1150}, {at: 4.2, value: 1150}, {at: 4.25, value: 1149.88}, {at: 4.266667, value: 1149.72}, {at: 4.283333, value: 1149.46}, {at: 4.3, value: 1149.06}, {at: 4.316667, value: 1148.51}, {at: 4.333333, value: 1147.78}, {at: 4.35, value: 1146.84}, {at: 4.366667, value: 1145.66}, {at: 4.383333, value: 1144.22}, {at: 4.4, value: 1142.5}, {at: 4.416667, value: 1140.46}, {at: 4.433333, value: 1138.09}, {at: 4.45, value: 1135.35}, {at: 4.466667, value: 1132.22}, {at: 4.483333, value: 1128.68}, {at: 4.5, value: 1124.69}, {at: 4.516667, value: 1120.23}, {at: 4.533333, value: 1115.28}, {at: 4.55, value: 1109.8}, {at: 4.566667, value: 1103.78}, {at: 4.583333, value: 1097.19}, {at: 4.616667, value: 1082.81}, {at: 4.633333, value: 1076.22}, {at: 4.65, value: 1070.2}, {at: 4.666667, value: 1064.72}, {at: 4.683333, value: 1059.77}, {at: 4.7, value: 1055.31}, {at: 4.716667, value: 1051.32}, {at: 4.733333, value: 1047.78}, {at: 4.75, value: 1044.65}, {at: 4.766667, value: 1041.91}, {at: 4.783333, value: 1039.54}, {at: 4.8, value: 1037.5}, {at: 4.816667, value: 1035.78}, {at: 4.833333, value: 1034.34}, {at: 4.85, value: 1033.16}, {at: 4.866667, value: 1032.22}, {at: 4.883333, value: 1031.49}, {at: 4.9, value: 1030.94}, {at: 4.916667, value: 1030.54}, {at: 4.933333, value: 1030.28}, {at: 4.95, value: 1030.12}, {at: 4.983333, value: 1030}, {at: 5.033333, value: 1030.07}, {at: 5.05, value: 1030.23}, {at: 5.066667, value: 1030.56}, {at: 5.083333, value: 1031.09}, {at: 5.1, value: 1031.88}, {at: 5.116667, value: 1032.98}, {at: 5.133333, value: 1034.44}, {at: 5.15, value: 1036.33}, {at: 5.166667, value: 1038.68}, {at: 5.183333, value: 1041.55}, {at: 5.2, value: 1045}, {at: 5.216667, value: 1049.07}, {at: 5.233333, value: 1053.82}, {at: 5.25, value: 1059.3}, {at: 5.266667, value: 1065.56}, {at: 5.283333, value: 1072.65}, {at: 5.3, value: 1080.63}, {at: 5.316667, value: 1089.54}, {at: 5.333333, value: 1099.44}, {at: 5.35, value: 1110.39}, {at: 5.366667, value: 1122.43}, {at: 5.383333, value: 1135.62}, {at: 5.416667, value: 1164.38}, {at: 5.433333, value: 1177.57}, {at: 5.45, value: 1189.61}, {at: 5.466667, value: 1200.56}, {at: 5.483333, value: 1210.46}, {at: 5.5, value: 1219.38}, {at: 5.516667, value: 1227.35}, {at: 5.533333, value: 1234.44}, {at: 5.55, value: 1240.7}, {at: 5.566667, value: 1246.18}, {at: 5.583333, value: 1250.93}, {at: 5.6, value: 1255}, {at: 5.616667, value: 1258.45}, {at: 5.633333, value: 1261.32}, {at: 5.65, value: 1263.67}, {at: 5.666667, value: 1265.56}, {at: 5.683333, value: 1267.02}, {at: 5.7, value: 1268.13}, {at: 5.716667, value: 1268.91}, {at: 5.733333, value: 1269.44}, {at: 5.75, value: 1269.77}, {at: 5.766667, value: 1269.93}, {at: 5.8, value: 1270}, {at: 5.983333, value: 1270}]}
        y={420}
      />
      <Rect
        id="aft"
        fill="{md.sys.color.surface-container-high}"
        h={430}
        matte={ref("box")}
        opacity={[{at: 0.25, value: 0}, {at: 0.483, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}"}]}
        radius={28}
        scale={[{at: 0.25, value: 0.85}, {at: 0.687, value: 1, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
        w={760}
        x={[{at: 3.3, value: 1400}, {at: 4, value: 960, ease: "inOutCubic"}]}
        y={420}
      />
    </Group>
    <Group id="aft-m@clip">
      <Rect
        id="box"
        fill="#fff"
        h={440}
        off={true}
        radius={28}
        w={[{at: 0, value: 1140}, {at: 4, value: 1140}, {at: 4.016667, value: 380}, {at: 4.2, value: 380}, {at: 4.233333, value: 380.07}, {at: 4.25, value: 380.23}, {at: 4.266667, value: 380.56}, {at: 4.283333, value: 381.09}, {at: 4.3, value: 381.88}, {at: 4.316667, value: 382.98}, {at: 4.333333, value: 384.44}, {at: 4.35, value: 386.33}, {at: 4.366667, value: 388.68}, {at: 4.383333, value: 391.55}, {at: 4.4, value: 395}, {at: 4.416667, value: 399.07}, {at: 4.433333, value: 403.82}, {at: 4.45, value: 409.3}, {at: 4.466667, value: 415.56}, {at: 4.483333, value: 422.65}, {at: 4.5, value: 430.62}, {at: 4.516667, value: 439.54}, {at: 4.533333, value: 449.44}, {at: 4.55, value: 460.39}, {at: 4.566667, value: 472.43}, {at: 4.583333, value: 485.62}, {at: 4.616667, value: 514.38}, {at: 4.633333, value: 527.57}, {at: 4.65, value: 539.61}, {at: 4.666667, value: 550.56}, {at: 4.683333, value: 560.46}, {at: 4.7, value: 569.38}, {at: 4.716667, value: 577.35}, {at: 4.733333, value: 584.44}, {at: 4.75, value: 590.7}, {at: 4.766667, value: 596.18}, {at: 4.783333, value: 600.93}, {at: 4.8, value: 605}, {at: 4.816667, value: 608.45}, {at: 4.833333, value: 611.32}, {at: 4.85, value: 613.67}, {at: 4.866667, value: 615.56}, {at: 4.883333, value: 617.02}, {at: 4.9, value: 618.13}, {at: 4.916667, value: 618.91}, {at: 4.933333, value: 619.44}, {at: 4.95, value: 619.77}, {at: 4.966667, value: 619.93}, {at: 4.983333, value: 619.99}, {at: 5.016667, value: 619.98}, {at: 5.033333, value: 619.86}, {at: 5.05, value: 619.53}, {at: 5.066667, value: 618.89}, {at: 5.083333, value: 617.83}, {at: 5.1, value: 616.25}, {at: 5.116667, value: 614.05}, {at: 5.133333, value: 611.11}, {at: 5.15, value: 607.34}, {at: 5.166667, value: 602.64}, {at: 5.183333, value: 596.89}, {at: 5.2, value: 590}, {at: 5.216667, value: 581.86}, {at: 5.233333, value: 572.36}, {at: 5.25, value: 561.41}, {at: 5.266667, value: 548.89}, {at: 5.283333, value: 534.7}, {at: 5.3, value: 518.75}, {at: 5.316667, value: 500.92}, {at: 5.333333, value: 481.11}, {at: 5.35, value: 459.22}, {at: 5.366667, value: 435.14}, {at: 5.383333, value: 408.77}, {at: 5.416667, value: 351.23}, {at: 5.433333, value: 324.86}, {at: 5.45, value: 300.78}, {at: 5.466667, value: 278.89}, {at: 5.483333, value: 259.08}, {at: 5.5, value: 241.25}, {at: 5.516667, value: 225.3}, {at: 5.533333, value: 211.11}, {at: 5.55, value: 198.59}, {at: 5.566667, value: 187.64}, {at: 5.583333, value: 178.14}, {at: 5.6, value: 170}, {at: 5.616667, value: 163.11}, {at: 5.633333, value: 157.36}, {at: 5.65, value: 152.66}, {at: 5.666667, value: 148.89}, {at: 5.683333, value: 145.95}, {at: 5.7, value: 143.75}, {at: 5.716667, value: 142.17}, {at: 5.733333, value: 141.11}, {at: 5.75, value: 140.47}, {at: 5.766667, value: 140.14}, {at: 5.783333, value: 140.02}, {at: 5.8, value: 140}, {at: 5.983333, value: 140}]}
        x={[{at: 0, value: 1150}, {at: 4.2, value: 1150}, {at: 4.25, value: 1149.88}, {at: 4.266667, value: 1149.72}, {at: 4.283333, value: 1149.46}, {at: 4.3, value: 1149.06}, {at: 4.316667, value: 1148.51}, {at: 4.333333, value: 1147.78}, {at: 4.35, value: 1146.84}, {at: 4.366667, value: 1145.66}, {at: 4.383333, value: 1144.22}, {at: 4.4, value: 1142.5}, {at: 4.416667, value: 1140.46}, {at: 4.433333, value: 1138.09}, {at: 4.45, value: 1135.35}, {at: 4.466667, value: 1132.22}, {at: 4.483333, value: 1128.68}, {at: 4.5, value: 1124.69}, {at: 4.516667, value: 1120.23}, {at: 4.533333, value: 1115.28}, {at: 4.55, value: 1109.8}, {at: 4.566667, value: 1103.78}, {at: 4.583333, value: 1097.19}, {at: 4.616667, value: 1082.81}, {at: 4.633333, value: 1076.22}, {at: 4.65, value: 1070.2}, {at: 4.666667, value: 1064.72}, {at: 4.683333, value: 1059.77}, {at: 4.7, value: 1055.31}, {at: 4.716667, value: 1051.32}, {at: 4.733333, value: 1047.78}, {at: 4.75, value: 1044.65}, {at: 4.766667, value: 1041.91}, {at: 4.783333, value: 1039.54}, {at: 4.8, value: 1037.5}, {at: 4.816667, value: 1035.78}, {at: 4.833333, value: 1034.34}, {at: 4.85, value: 1033.16}, {at: 4.866667, value: 1032.22}, {at: 4.883333, value: 1031.49}, {at: 4.9, value: 1030.94}, {at: 4.916667, value: 1030.54}, {at: 4.933333, value: 1030.28}, {at: 4.95, value: 1030.12}, {at: 4.983333, value: 1030}, {at: 5.033333, value: 1030.07}, {at: 5.05, value: 1030.23}, {at: 5.066667, value: 1030.56}, {at: 5.083333, value: 1031.09}, {at: 5.1, value: 1031.88}, {at: 5.116667, value: 1032.98}, {at: 5.133333, value: 1034.44}, {at: 5.15, value: 1036.33}, {at: 5.166667, value: 1038.68}, {at: 5.183333, value: 1041.55}, {at: 5.2, value: 1045}, {at: 5.216667, value: 1049.07}, {at: 5.233333, value: 1053.82}, {at: 5.25, value: 1059.3}, {at: 5.266667, value: 1065.56}, {at: 5.283333, value: 1072.65}, {at: 5.3, value: 1080.63}, {at: 5.316667, value: 1089.54}, {at: 5.333333, value: 1099.44}, {at: 5.35, value: 1110.39}, {at: 5.366667, value: 1122.43}, {at: 5.383333, value: 1135.62}, {at: 5.416667, value: 1164.38}, {at: 5.433333, value: 1177.57}, {at: 5.45, value: 1189.61}, {at: 5.466667, value: 1200.56}, {at: 5.483333, value: 1210.46}, {at: 5.5, value: 1219.38}, {at: 5.516667, value: 1227.35}, {at: 5.533333, value: 1234.44}, {at: 5.55, value: 1240.7}, {at: 5.566667, value: 1246.18}, {at: 5.583333, value: 1250.93}, {at: 5.6, value: 1255}, {at: 5.616667, value: 1258.45}, {at: 5.633333, value: 1261.32}, {at: 5.65, value: 1263.67}, {at: 5.666667, value: 1265.56}, {at: 5.683333, value: 1267.02}, {at: 5.7, value: 1268.13}, {at: 5.716667, value: 1268.91}, {at: 5.733333, value: 1269.44}, {at: 5.75, value: 1269.77}, {at: 5.766667, value: 1269.93}, {at: 5.8, value: 1270}, {at: 5.983333, value: 1270}]}
        y={420}
      />
      <ElPanelCompareAftM
        id="aft-m"
        matte={ref("box")}
        opacity={[{at: 0.45, value: 0}, {at: 0.95, value: 1, ease: "out(2)"}]}
        scale={[{at: 0.45, value: 0.6}, {at: 1.05, value: 1, ease: "outBack(1.4)"}]}
        x={[{at: 3.3, value: 1200}, {at: 4, value: 760, ease: "inOutCubic"}]}
        y={420}
      />
    </Group>
    <Group id="aft-a@clip">
      <Rect
        id="box"
        fill="#fff"
        h={440}
        off={true}
        radius={28}
        w={[{at: 0, value: 1140}, {at: 4, value: 1140}, {at: 4.016667, value: 380}, {at: 4.2, value: 380}, {at: 4.233333, value: 380.07}, {at: 4.25, value: 380.23}, {at: 4.266667, value: 380.56}, {at: 4.283333, value: 381.09}, {at: 4.3, value: 381.88}, {at: 4.316667, value: 382.98}, {at: 4.333333, value: 384.44}, {at: 4.35, value: 386.33}, {at: 4.366667, value: 388.68}, {at: 4.383333, value: 391.55}, {at: 4.4, value: 395}, {at: 4.416667, value: 399.07}, {at: 4.433333, value: 403.82}, {at: 4.45, value: 409.3}, {at: 4.466667, value: 415.56}, {at: 4.483333, value: 422.65}, {at: 4.5, value: 430.62}, {at: 4.516667, value: 439.54}, {at: 4.533333, value: 449.44}, {at: 4.55, value: 460.39}, {at: 4.566667, value: 472.43}, {at: 4.583333, value: 485.62}, {at: 4.616667, value: 514.38}, {at: 4.633333, value: 527.57}, {at: 4.65, value: 539.61}, {at: 4.666667, value: 550.56}, {at: 4.683333, value: 560.46}, {at: 4.7, value: 569.38}, {at: 4.716667, value: 577.35}, {at: 4.733333, value: 584.44}, {at: 4.75, value: 590.7}, {at: 4.766667, value: 596.18}, {at: 4.783333, value: 600.93}, {at: 4.8, value: 605}, {at: 4.816667, value: 608.45}, {at: 4.833333, value: 611.32}, {at: 4.85, value: 613.67}, {at: 4.866667, value: 615.56}, {at: 4.883333, value: 617.02}, {at: 4.9, value: 618.13}, {at: 4.916667, value: 618.91}, {at: 4.933333, value: 619.44}, {at: 4.95, value: 619.77}, {at: 4.966667, value: 619.93}, {at: 4.983333, value: 619.99}, {at: 5.016667, value: 619.98}, {at: 5.033333, value: 619.86}, {at: 5.05, value: 619.53}, {at: 5.066667, value: 618.89}, {at: 5.083333, value: 617.83}, {at: 5.1, value: 616.25}, {at: 5.116667, value: 614.05}, {at: 5.133333, value: 611.11}, {at: 5.15, value: 607.34}, {at: 5.166667, value: 602.64}, {at: 5.183333, value: 596.89}, {at: 5.2, value: 590}, {at: 5.216667, value: 581.86}, {at: 5.233333, value: 572.36}, {at: 5.25, value: 561.41}, {at: 5.266667, value: 548.89}, {at: 5.283333, value: 534.7}, {at: 5.3, value: 518.75}, {at: 5.316667, value: 500.92}, {at: 5.333333, value: 481.11}, {at: 5.35, value: 459.22}, {at: 5.366667, value: 435.14}, {at: 5.383333, value: 408.77}, {at: 5.416667, value: 351.23}, {at: 5.433333, value: 324.86}, {at: 5.45, value: 300.78}, {at: 5.466667, value: 278.89}, {at: 5.483333, value: 259.08}, {at: 5.5, value: 241.25}, {at: 5.516667, value: 225.3}, {at: 5.533333, value: 211.11}, {at: 5.55, value: 198.59}, {at: 5.566667, value: 187.64}, {at: 5.583333, value: 178.14}, {at: 5.6, value: 170}, {at: 5.616667, value: 163.11}, {at: 5.633333, value: 157.36}, {at: 5.65, value: 152.66}, {at: 5.666667, value: 148.89}, {at: 5.683333, value: 145.95}, {at: 5.7, value: 143.75}, {at: 5.716667, value: 142.17}, {at: 5.733333, value: 141.11}, {at: 5.75, value: 140.47}, {at: 5.766667, value: 140.14}, {at: 5.783333, value: 140.02}, {at: 5.8, value: 140}, {at: 5.983333, value: 140}]}
        x={[{at: 0, value: 1150}, {at: 4.2, value: 1150}, {at: 4.25, value: 1149.88}, {at: 4.266667, value: 1149.72}, {at: 4.283333, value: 1149.46}, {at: 4.3, value: 1149.06}, {at: 4.316667, value: 1148.51}, {at: 4.333333, value: 1147.78}, {at: 4.35, value: 1146.84}, {at: 4.366667, value: 1145.66}, {at: 4.383333, value: 1144.22}, {at: 4.4, value: 1142.5}, {at: 4.416667, value: 1140.46}, {at: 4.433333, value: 1138.09}, {at: 4.45, value: 1135.35}, {at: 4.466667, value: 1132.22}, {at: 4.483333, value: 1128.68}, {at: 4.5, value: 1124.69}, {at: 4.516667, value: 1120.23}, {at: 4.533333, value: 1115.28}, {at: 4.55, value: 1109.8}, {at: 4.566667, value: 1103.78}, {at: 4.583333, value: 1097.19}, {at: 4.616667, value: 1082.81}, {at: 4.633333, value: 1076.22}, {at: 4.65, value: 1070.2}, {at: 4.666667, value: 1064.72}, {at: 4.683333, value: 1059.77}, {at: 4.7, value: 1055.31}, {at: 4.716667, value: 1051.32}, {at: 4.733333, value: 1047.78}, {at: 4.75, value: 1044.65}, {at: 4.766667, value: 1041.91}, {at: 4.783333, value: 1039.54}, {at: 4.8, value: 1037.5}, {at: 4.816667, value: 1035.78}, {at: 4.833333, value: 1034.34}, {at: 4.85, value: 1033.16}, {at: 4.866667, value: 1032.22}, {at: 4.883333, value: 1031.49}, {at: 4.9, value: 1030.94}, {at: 4.916667, value: 1030.54}, {at: 4.933333, value: 1030.28}, {at: 4.95, value: 1030.12}, {at: 4.983333, value: 1030}, {at: 5.033333, value: 1030.07}, {at: 5.05, value: 1030.23}, {at: 5.066667, value: 1030.56}, {at: 5.083333, value: 1031.09}, {at: 5.1, value: 1031.88}, {at: 5.116667, value: 1032.98}, {at: 5.133333, value: 1034.44}, {at: 5.15, value: 1036.33}, {at: 5.166667, value: 1038.68}, {at: 5.183333, value: 1041.55}, {at: 5.2, value: 1045}, {at: 5.216667, value: 1049.07}, {at: 5.233333, value: 1053.82}, {at: 5.25, value: 1059.3}, {at: 5.266667, value: 1065.56}, {at: 5.283333, value: 1072.65}, {at: 5.3, value: 1080.63}, {at: 5.316667, value: 1089.54}, {at: 5.333333, value: 1099.44}, {at: 5.35, value: 1110.39}, {at: 5.366667, value: 1122.43}, {at: 5.383333, value: 1135.62}, {at: 5.416667, value: 1164.38}, {at: 5.433333, value: 1177.57}, {at: 5.45, value: 1189.61}, {at: 5.466667, value: 1200.56}, {at: 5.483333, value: 1210.46}, {at: 5.5, value: 1219.38}, {at: 5.516667, value: 1227.35}, {at: 5.533333, value: 1234.44}, {at: 5.55, value: 1240.7}, {at: 5.566667, value: 1246.18}, {at: 5.583333, value: 1250.93}, {at: 5.6, value: 1255}, {at: 5.616667, value: 1258.45}, {at: 5.633333, value: 1261.32}, {at: 5.65, value: 1263.67}, {at: 5.666667, value: 1265.56}, {at: 5.683333, value: 1267.02}, {at: 5.7, value: 1268.13}, {at: 5.716667, value: 1268.91}, {at: 5.733333, value: 1269.44}, {at: 5.75, value: 1269.77}, {at: 5.766667, value: 1269.93}, {at: 5.8, value: 1270}, {at: 5.983333, value: 1270}]}
        y={420}
      />
      <Rect
        id="aft-a"
        fill="{md.sys.color.on-surface}"
        h={34}
        matte={ref("box")}
        radius={9999}
        w={[{at: 0.55, value: 0}, {at: 0.912, value: 340, spring: "{md.sys.motion.spring.expressive.spatial.fast}"}]}
        x={[{at: 3.3, value: 1510}, {at: 4, value: 1070, ease: "inOutCubic"}]}
        y={380}
      />
    </Group>
    <Group id="aft-b@clip">
      <Rect
        id="box"
        fill="#fff"
        h={440}
        off={true}
        radius={28}
        w={[{at: 0, value: 1140}, {at: 4, value: 1140}, {at: 4.016667, value: 380}, {at: 4.2, value: 380}, {at: 4.233333, value: 380.07}, {at: 4.25, value: 380.23}, {at: 4.266667, value: 380.56}, {at: 4.283333, value: 381.09}, {at: 4.3, value: 381.88}, {at: 4.316667, value: 382.98}, {at: 4.333333, value: 384.44}, {at: 4.35, value: 386.33}, {at: 4.366667, value: 388.68}, {at: 4.383333, value: 391.55}, {at: 4.4, value: 395}, {at: 4.416667, value: 399.07}, {at: 4.433333, value: 403.82}, {at: 4.45, value: 409.3}, {at: 4.466667, value: 415.56}, {at: 4.483333, value: 422.65}, {at: 4.5, value: 430.62}, {at: 4.516667, value: 439.54}, {at: 4.533333, value: 449.44}, {at: 4.55, value: 460.39}, {at: 4.566667, value: 472.43}, {at: 4.583333, value: 485.62}, {at: 4.616667, value: 514.38}, {at: 4.633333, value: 527.57}, {at: 4.65, value: 539.61}, {at: 4.666667, value: 550.56}, {at: 4.683333, value: 560.46}, {at: 4.7, value: 569.38}, {at: 4.716667, value: 577.35}, {at: 4.733333, value: 584.44}, {at: 4.75, value: 590.7}, {at: 4.766667, value: 596.18}, {at: 4.783333, value: 600.93}, {at: 4.8, value: 605}, {at: 4.816667, value: 608.45}, {at: 4.833333, value: 611.32}, {at: 4.85, value: 613.67}, {at: 4.866667, value: 615.56}, {at: 4.883333, value: 617.02}, {at: 4.9, value: 618.13}, {at: 4.916667, value: 618.91}, {at: 4.933333, value: 619.44}, {at: 4.95, value: 619.77}, {at: 4.966667, value: 619.93}, {at: 4.983333, value: 619.99}, {at: 5.016667, value: 619.98}, {at: 5.033333, value: 619.86}, {at: 5.05, value: 619.53}, {at: 5.066667, value: 618.89}, {at: 5.083333, value: 617.83}, {at: 5.1, value: 616.25}, {at: 5.116667, value: 614.05}, {at: 5.133333, value: 611.11}, {at: 5.15, value: 607.34}, {at: 5.166667, value: 602.64}, {at: 5.183333, value: 596.89}, {at: 5.2, value: 590}, {at: 5.216667, value: 581.86}, {at: 5.233333, value: 572.36}, {at: 5.25, value: 561.41}, {at: 5.266667, value: 548.89}, {at: 5.283333, value: 534.7}, {at: 5.3, value: 518.75}, {at: 5.316667, value: 500.92}, {at: 5.333333, value: 481.11}, {at: 5.35, value: 459.22}, {at: 5.366667, value: 435.14}, {at: 5.383333, value: 408.77}, {at: 5.416667, value: 351.23}, {at: 5.433333, value: 324.86}, {at: 5.45, value: 300.78}, {at: 5.466667, value: 278.89}, {at: 5.483333, value: 259.08}, {at: 5.5, value: 241.25}, {at: 5.516667, value: 225.3}, {at: 5.533333, value: 211.11}, {at: 5.55, value: 198.59}, {at: 5.566667, value: 187.64}, {at: 5.583333, value: 178.14}, {at: 5.6, value: 170}, {at: 5.616667, value: 163.11}, {at: 5.633333, value: 157.36}, {at: 5.65, value: 152.66}, {at: 5.666667, value: 148.89}, {at: 5.683333, value: 145.95}, {at: 5.7, value: 143.75}, {at: 5.716667, value: 142.17}, {at: 5.733333, value: 141.11}, {at: 5.75, value: 140.47}, {at: 5.766667, value: 140.14}, {at: 5.783333, value: 140.02}, {at: 5.8, value: 140}, {at: 5.983333, value: 140}]}
        x={[{at: 0, value: 1150}, {at: 4.2, value: 1150}, {at: 4.25, value: 1149.88}, {at: 4.266667, value: 1149.72}, {at: 4.283333, value: 1149.46}, {at: 4.3, value: 1149.06}, {at: 4.316667, value: 1148.51}, {at: 4.333333, value: 1147.78}, {at: 4.35, value: 1146.84}, {at: 4.366667, value: 1145.66}, {at: 4.383333, value: 1144.22}, {at: 4.4, value: 1142.5}, {at: 4.416667, value: 1140.46}, {at: 4.433333, value: 1138.09}, {at: 4.45, value: 1135.35}, {at: 4.466667, value: 1132.22}, {at: 4.483333, value: 1128.68}, {at: 4.5, value: 1124.69}, {at: 4.516667, value: 1120.23}, {at: 4.533333, value: 1115.28}, {at: 4.55, value: 1109.8}, {at: 4.566667, value: 1103.78}, {at: 4.583333, value: 1097.19}, {at: 4.616667, value: 1082.81}, {at: 4.633333, value: 1076.22}, {at: 4.65, value: 1070.2}, {at: 4.666667, value: 1064.72}, {at: 4.683333, value: 1059.77}, {at: 4.7, value: 1055.31}, {at: 4.716667, value: 1051.32}, {at: 4.733333, value: 1047.78}, {at: 4.75, value: 1044.65}, {at: 4.766667, value: 1041.91}, {at: 4.783333, value: 1039.54}, {at: 4.8, value: 1037.5}, {at: 4.816667, value: 1035.78}, {at: 4.833333, value: 1034.34}, {at: 4.85, value: 1033.16}, {at: 4.866667, value: 1032.22}, {at: 4.883333, value: 1031.49}, {at: 4.9, value: 1030.94}, {at: 4.916667, value: 1030.54}, {at: 4.933333, value: 1030.28}, {at: 4.95, value: 1030.12}, {at: 4.983333, value: 1030}, {at: 5.033333, value: 1030.07}, {at: 5.05, value: 1030.23}, {at: 5.066667, value: 1030.56}, {at: 5.083333, value: 1031.09}, {at: 5.1, value: 1031.88}, {at: 5.116667, value: 1032.98}, {at: 5.133333, value: 1034.44}, {at: 5.15, value: 1036.33}, {at: 5.166667, value: 1038.68}, {at: 5.183333, value: 1041.55}, {at: 5.2, value: 1045}, {at: 5.216667, value: 1049.07}, {at: 5.233333, value: 1053.82}, {at: 5.25, value: 1059.3}, {at: 5.266667, value: 1065.56}, {at: 5.283333, value: 1072.65}, {at: 5.3, value: 1080.63}, {at: 5.316667, value: 1089.54}, {at: 5.333333, value: 1099.44}, {at: 5.35, value: 1110.39}, {at: 5.366667, value: 1122.43}, {at: 5.383333, value: 1135.62}, {at: 5.416667, value: 1164.38}, {at: 5.433333, value: 1177.57}, {at: 5.45, value: 1189.61}, {at: 5.466667, value: 1200.56}, {at: 5.483333, value: 1210.46}, {at: 5.5, value: 1219.38}, {at: 5.516667, value: 1227.35}, {at: 5.533333, value: 1234.44}, {at: 5.55, value: 1240.7}, {at: 5.566667, value: 1246.18}, {at: 5.583333, value: 1250.93}, {at: 5.6, value: 1255}, {at: 5.616667, value: 1258.45}, {at: 5.633333, value: 1261.32}, {at: 5.65, value: 1263.67}, {at: 5.666667, value: 1265.56}, {at: 5.683333, value: 1267.02}, {at: 5.7, value: 1268.13}, {at: 5.716667, value: 1268.91}, {at: 5.733333, value: 1269.44}, {at: 5.75, value: 1269.77}, {at: 5.766667, value: 1269.93}, {at: 5.8, value: 1270}, {at: 5.983333, value: 1270}]}
        y={420}
      />
      <Rect
        id="aft-b"
        fill="{md.sys.color.tertiary}"
        h={22}
        matte={ref("box")}
        radius={9999}
        w={[{at: 0.616667, value: 0}, {at: 0.978667, value: 260, spring: "{md.sys.motion.spring.expressive.spatial.fast}"}]}
        x={[{at: 3.3, value: 1470}, {at: 4, value: 1030, ease: "inOutCubic"}]}
        y={450}
      />
    </Group>
    <Rect
      id="tag1"
      fill="{md.sys.color.secondary-container}"
      h={52}
      radius={9999}
      scale={[{at: 0.5, value: 0}, {at: 1.1, value: 1, ease: "outBack(1.4)"}]}
      w={130}
      x={[{at: 3.3, value: 240}, {at: 4, value: 640, ease: "inOutCubic"}]}
      y={170}
    />
    <Text
      id="tag1-t"
      align="center"
      color="{md.sys.color.on-secondary-container}"
      font="flex"
      opacity={[{at: 0.55, value: 0}, {at: 1.05, value: 1, ease: "out(2)"}]}
      size={28}
      text="之前"
      weight={600}
      x={[{at: 3.3, value: 240}, {at: 4, value: 640, ease: "inOutCubic"}]}
      y={170}
    />
    <Rect
      id="tag2"
      fill="{md.sys.color.primary-container}"
      h={52}
      radius={9999}
      scale={[{at: 0.6, value: 0}, {at: 1.2, value: 1, ease: "outBack(1.4)"}]}
      w={130}
      x={[{at: 3.3, value: 1120}, {at: 4, value: 1270, ease: "inOutCubic"}]}
      y={170}
    />
    <Text
      id="tag2-t"
      align="center"
      color="{md.sys.color.on-primary-container}"
      font="flex"
      opacity={[{at: 0.65, value: 0}, {at: 1.15, value: 1, ease: "out(2)"}]}
      size={28}
      text="之后"
      weight={600}
      x={[{at: 3.3, value: 1120}, {at: 4, value: 1270, ease: "inOutCubic"}]}
      y={170}
    />
    <Group id="track@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 104}, {at: 2.05, value: 104}, {at: 2.066667, value: 100000}, {at: 5.983333, value: 100000}]}
        off={true}
        w={[{at: 0, value: 0.01}, {at: 1.516667, value: 0.01}, {at: 1.533333, value: 7.6454}, {at: 1.55, value: 33.04}, {at: 1.566667, value: 80.41}, {at: 1.583333, value: 153.97}, {at: 1.6, value: 255.94}, {at: 1.616667, value: 383.43}, {at: 1.633333, value: 526.72}, {at: 1.65, value: 672.79}, {at: 1.666667, value: 811.26}, {at: 1.683333, value: 936.86}, {at: 1.7, value: 1048.23}, {at: 1.716667, value: 1145.96}, {at: 1.733333, value: 1231.39}, {at: 1.75, value: 1305.98}, {at: 1.766667, value: 1371.11}, {at: 1.783333, value: 1427.94}, {at: 1.8, value: 1477.51}, {at: 1.816667, value: 1520.67}, {at: 1.833333, value: 1558.14}, {at: 1.85, value: 1590.52}, {at: 1.866667, value: 1618.34}, {at: 1.883333, value: 1642.04}, {at: 1.9, value: 1661.99}, {at: 1.916667, value: 1678.54}, {at: 1.933333, value: 1691.96}, {at: 1.95, value: 1702.51}, {at: 1.966667, value: 1710.4}, {at: 1.983333, value: 1715.83}, {at: 2, value: 1718.98}, {at: 2.016667, value: 1720}, {at: 2.033333, value: 1720}, {at: 2.05, value: 0}, {at: 2.066667, value: 100000}, {at: 5.983333, value: 100000}]}
        x={[{at: 0, value: 140}, {at: 1.516667, value: 140}, {at: 1.533333, value: 143.64}, {at: 1.55, value: 155.75}, {at: 1.566667, value: 178.33}, {at: 1.583333, value: 213.4}, {at: 1.6, value: 262.01}, {at: 1.616667, value: 322.79}, {at: 1.633333, value: 391.11}, {at: 1.65, value: 460.75}, {at: 1.666667, value: 526.76}, {at: 1.683333, value: 586.64}, {at: 1.7, value: 639.73}, {at: 1.716667, value: 686.33}, {at: 1.733333, value: 727.06}, {at: 1.75, value: 762.62}, {at: 1.766667, value: 793.67}, {at: 1.783333, value: 820.76}, {at: 1.8, value: 844.4}, {at: 1.816667, value: 864.97}, {at: 1.833333, value: 882.83}, {at: 1.85, value: 898.27}, {at: 1.866667, value: 911.53}, {at: 1.883333, value: 922.83}, {at: 1.9, value: 932.35}, {at: 1.916667, value: 940.23}, {at: 1.933333, value: 946.63}, {at: 1.95, value: 951.66}, {at: 1.966667, value: 955.42}, {at: 1.983333, value: 958.01}, {at: 2, value: 959.51}, {at: 2.016667, value: 960}, {at: 2.05, value: 960}, {at: 2.066667, value: 0}, {at: 5.983333, value: 0}]}
        y={[{at: 0, value: 820}, {at: 2.05, value: 820}, {at: 2.066667, value: 0}, {at: 5.983333, value: 0}]}
      />
      <Rect
        id="track"
        fill="{md.sys.color.surface-container}"
        h={64}
        matte={ref("box")}
        opacity={[{at: 0.7, value: 0}, {at: 0.933, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}"}]}
        radius={20}
        scale={[{at: 0.7, value: 0.85}, {at: 1.137, value: 1, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
        w={1640}
        x={960}
        y={820}
      />
    </Group>
    <Rect
      id="span0"
      fill="{md.sys.color.tertiary-container}"
      h={40}
      radius={12}
      w={[{at: 1.566667, value: 0}, {at: 1.928667, value: 260, spring: "{md.sys.motion.spring.expressive.spatial.fast}"}]}
      x={420}
      y={820}
    />
    <Rect
      id="span1"
      fill="{md.sys.color.tertiary-container}"
      h={40}
      radius={12}
      w={[{at: 1.566667, value: 0}, {at: 1.928667, value: 380, spring: "{md.sys.motion.spring.expressive.spatial.fast}"}]}
      x={900}
      y={820}
    />
    <Rect
      id="span2"
      fill="{md.sys.color.tertiary-container}"
      h={40}
      radius={12}
      w={[{at: 1.566667, value: 0}, {at: 1.928667, value: 200, spring: "{md.sys.motion.spring.expressive.spatial.fast}"}]}
      x={1500}
      y={820}
    />
    <Rect
      id="play"
      fill="{md.sys.color.primary}"
      h={96}
      opacity={[{at: 1.566667, value: 0}, {at: 2.066667, value: 1, ease: "out(2)"}]}
      radius={4}
      w={8}
      x={[{at: 0.9, value: 160}, {at: 3.1, value: 1760, ease: "inOutSine"}]}
      y={820}
    />
    <Rect
      id="divider"
      fill="{md.sys.color.on-surface}"
      h={470}
      opacity={[{at: 4, value: 0}, {at: 4.2, value: 1, ease: "outQuad"}]}
      radius={4}
      w={8}
      x={[{at: 4.2, value: 960}, {at: 5, value: 720, ease: "inOutCubic"}, {at: 5.8, value: 1200, ease: "inOutCubic"}]}
      y={420}
    />
    <Group id="knob@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 100000}, {at: 5.55, value: 100000}, {at: 5.566667, value: 0.01}, {at: 5.983333, value: 0.01}]}
        off={true}
        w={[{at: 0, value: 100000}, {at: 5.55, value: 100000}, {at: 5.566667, value: 0.01}, {at: 5.983333, value: 0.01}]}
        x={[{at: 0, value: 0}, {at: 5.55, value: 0}, {at: 5.566667, value: -99999}, {at: 5.983333, value: -99999}]}
        y={[{at: 0, value: 0}, {at: 5.55, value: 0}, {at: 5.566667, value: -99999}, {at: 5.983333, value: -99999}]}
      />
      <Rect
        id="knob"
        fill="{md.sys.color.on-surface}"
        h={64}
        matte={ref("box")}
        opacity={[{at: 4, value: 0}, {at: 4.2, value: 1, ease: "outQuad"}]}
        radius={9999}
        w={64}
        x={[{at: 4.2, value: 960}, {at: 5, value: 720, ease: "inOutCubic"}, {at: 5.8, value: 1200, ease: "inOutCubic"}]}
        y={420}
      />
    </Group>
  </Composition>
);
