import SoftBurst from "@moga/m3e/soft-burst.tsx";
import Sunny from "@moga/m3e/sunny.tsx";
import Cookie9 from "@moga/m3e/cookie-9.tsx";
import Cookie12 from "@moga/m3e/cookie-12.tsx";

export const meta = {"title":"Shape rise transition"};

export default (
  <Composition
    id="x-rise"
    background="transparent"
    duration={3.4}
    fps={60}
    height={1080}
    seed="classic-blue"
    variant="tonal-spot"
    width={1920}
  >
    <Rect
      id="body"
      fill="{md.sys.color.primary-container}"
      h={1200}
      w={2120}
      x={960}
      y={[{at: 0.2, value: 2370}, {at: 2.8, value: -1290, ease: "inOutCubic"}]}
    />
    <Group id="r0">
      <Morph
        id="shape"
        fill="#e9cdfd"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: -0.0875}, {at: 0.383333, value: -0.4226}, {at: 0.466667, value: -0.891}, {at: 0.566667, value: -1.6748}, {at: 0.666667, value: -2.6922}, {at: 0.766667, value: -3.9321}, {at: 0.866667, value: -5.381}, {at: 0.966667, value: -7.0229}, {at: 1.05, value: -8.5256}, {at: 1.133333, value: -10.14}, {at: 1.233333, value: -12.2}, {at: 1.333333, value: -14.38}, {at: 1.516667, value: -18.61}, {at: 1.933333, value: -28.56}, {at: 2.05, value: -31.24}, {at: 2.15, value: -33.44}, {at: 2.25, value: -35.53}, {at: 2.35, value: -37.47}, {at: 2.45, value: -39.26}, {at: 2.533333, value: -40.62}, {at: 2.616667, value: -41.84}, {at: 2.7, value: -42.92}, {at: 2.783333, value: -43.85}, {at: 2.866667, value: -44.61}, {at: 2.95, value: -45.22}, {at: 3.033333, value: -45.65}, {at: 3.116667, value: -45.91}, {at: 3.2, value: -46}, {at: 3.383333, value: -46}]}
        scale={2.37}
        x={-11}
        y={[{at: 0.3, value: 1472}, {at: 2.9, value: -2188, ease: 'inOutCubic'}]}
      >
        <SoftBurst id="from" />
        <Sunny id="to" />
      </Morph>
    </Group>
    <Rect
      id="r1"
      fill="{md.sys.color.secondary-container}"
      h={293}
      radius={9999}
      w={293}
      x={130}
      y={[{at: 0.216667, value: 1454}, {at: 2.816667, value: -2206, ease: "inOutCubic"}]}
    />
    <Group id="r2">
      <Morph
        id="shape"
        fill="#b0bff4"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: 0.1142}, {at: 0.383333, value: 0.5512}, {at: 0.466667, value: 1.1621}, {at: 0.566667, value: 2.1845}, {at: 0.666667, value: 3.5116}, {at: 0.766667, value: 5.1289}, {at: 0.866667, value: 7.0187}, {at: 0.966667, value: 9.1602}, {at: 1.05, value: 11.12}, {at: 1.133333, value: 13.22}, {at: 1.233333, value: 15.92}, {at: 1.333333, value: 18.76}, {at: 1.516667, value: 24.28}, {at: 1.933333, value: 37.26}, {at: 2.05, value: 40.75}, {at: 2.15, value: 43.62}, {at: 2.25, value: 46.34}, {at: 2.35, value: 48.88}, {at: 2.45, value: 51.21}, {at: 2.533333, value: 52.98}, {at: 2.616667, value: 54.57}, {at: 2.7, value: 55.98}, {at: 2.783333, value: 57.19}, {at: 2.866667, value: 58.19}, {at: 2.95, value: 58.98}, {at: 3.033333, value: 59.54}, {at: 3.116667, value: 59.89}, {at: 3.2, value: 60}, {at: 3.383333, value: 60}]}
        scale={3.34}
        x={341}
        y={[{at: 0.2, value: 1441}, {at: 2.8, value: -2219, ease: 'inOutCubic'}]}
      >
        <SoftBurst id="from" />
        <Sunny id="to" />
      </Morph>
    </Group>
    <Rect
      id="r3"
      fill="{md.sys.color.primary-container}"
      h={212}
      radius={9999}
      rotate={[{at: 0.2, value: -17}, {at: 2.8, value: -14, ease: "inOutSine"}]}
      w={514}
      x={607}
      y={[{at: 0.183333, value: 1449}, {at: 2.783333, value: -2211, ease: "inOutCubic"}]}
    />
    <Rect
      id="r4"
      fill="{md.sys.color.tertiary-container}"
      h={188}
      radius={9999}
      rotate={[{at: 0.2, value: 26}, {at: 2.8, value: -37, ease: "inOutSine"}]}
      w={456}
      x={809}
      y={[{at: 0.216667, value: 1467}, {at: 2.816667, value: -2193, ease: "inOutCubic"}]}
    />
    <Rect
      id="r5"
      fill="{md.sys.color.tertiary-container}"
      h={173}
      radius={9999}
      rotate={[{at: 0.2, value: -29}, {at: 2.8, value: 26, ease: "inOutSine"}]}
      w={420}
      x={996}
      y={[{at: 0.316667, value: 1520}, {at: 2.916667, value: -2140, ease: "inOutCubic"}]}
    />
    <Rect
      id="r6"
      fill="{md.sys.color.tertiary-container}"
      h={184}
      radius={9999}
      rotate={[{at: 0.2, value: 7}, {at: 2.8, value: 39, ease: "inOutSine"}]}
      w={445}
      x={1156}
      y={[{at: 0.166667, value: 1493}, {at: 2.766667, value: -2167, ease: "inOutCubic"}]}
    />
    <Group id="r7">
      <Morph
        id="shape"
        fill="#4e5e8c"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: 0.1503}, {at: 0.366667, value: 0.6001}, {at: 0.45, value: 1.3459}, {at: 0.533333, value: 2.3821}, {at: 0.616667, value: 3.7008}, {at: 0.7, value: 5.292}, {at: 0.783333, value: 7.1435}, {at: 0.866667, value: 9.2412}, {at: 0.95, value: 11.57}, {at: 1.05, value: 14.64}, {at: 1.15, value: 17.99}, {at: 1.25, value: 21.57}, {at: 1.35, value: 25.34}, {at: 1.466667, value: 29.94}, {at: 1.883333, value: 47.04}, {at: 1.983333, value: 51.05}, {at: 2.066667, value: 54.3}, {at: 2.166667, value: 58.04}, {at: 2.266667, value: 61.59}, {at: 2.35, value: 64.36}, {at: 2.433333, value: 66.94}, {at: 2.533333, value: 69.76}, {at: 2.633333, value: 72.25}, {at: 2.733333, value: 74.38}, {at: 2.833333, value: 76.12}, {at: 2.883333, value: 76.85}, {at: 2.933333, value: 77.47}, {at: 3.016667, value: 78.27}, {at: 3.066667, value: 78.62}, {at: 3.116667, value: 78.85}, {at: 3.2, value: 79}, {at: 3.383333, value: 79}]}
        scale={3.16}
        x={1310}
        y={[{at: 0.166667, value: 1516}, {at: 2.766667, value: -2144, ease: 'inOutCubic'}]}
      >
        <SoftBurst id="from" />
        <Sunny id="to" />
      </Morph>
    </Group>
    <Rect
      id="r8"
      fill="{md.sys.color.secondary-container}"
      h={217}
      radius={9999}
      rotate={[{at: 0.2, value: 30}, {at: 2.8, value: -24, ease: "inOutSine"}]}
      w={525}
      x={1571}
      y={[{at: 0.266667, value: 1480}, {at: 2.866667, value: -2180, ease: "inOutCubic"}]}
    />
    <Rect
      id="r9"
      fill="{md.sys.color.primary-container}"
      h={337}
      radius={101}
      rotate={[{at: 0.2, value: 2}, {at: 2.8, value: -97, ease: "inOutSine"}]}
      w={337}
      x={1712}
      y={[{at: 0.216667, value: 1485}, {at: 2.816667, value: -2175, ease: "inOutCubic"}]}
    />
    <Group id="r10">
      <Morph
        id="shape"
        fill="#b0bff4"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: 0.1598}, {at: 0.366667, value: 0.6381}, {at: 0.45, value: 1.4311}, {at: 0.533333, value: 2.5329}, {at: 0.616667, value: 3.9351}, {at: 0.7, value: 5.6269}, {at: 0.783333, value: 7.5956}, {at: 0.866667, value: 9.8261}, {at: 0.95, value: 12.3}, {at: 1.05, value: 15.57}, {at: 1.15, value: 19.13}, {at: 1.25, value: 22.93}, {at: 1.35, value: 26.95}, {at: 1.466667, value: 31.84}, {at: 1.883333, value: 50.01}, {at: 1.983333, value: 54.28}, {at: 2.066667, value: 57.73}, {at: 2.166667, value: 61.72}, {at: 2.266667, value: 65.49}, {at: 2.35, value: 68.43}, {at: 2.433333, value: 71.18}, {at: 2.533333, value: 74.17}, {at: 2.633333, value: 76.82}, {at: 2.733333, value: 79.08}, {at: 2.783333, value: 80.06}, {at: 2.833333, value: 80.94}, {at: 2.883333, value: 81.71}, {at: 2.933333, value: 82.37}, {at: 3.016667, value: 83.23}, {at: 3.066667, value: 83.59}, {at: 3.116667, value: 83.84}, {at: 3.2, value: 84}, {at: 3.383333, value: 84}]}
        scale={2.6}
        x={2000}
        y={[{at: 0.283333, value: 1463}, {at: 2.883333, value: -2197, ease: 'inOutCubic'}]}
      >
        <Cookie9 id="from" />
        <Cookie12 id="to" />
      </Morph>
    </Group>
    <Group id="r11">
      <Morph
        id="shape"
        fill="#dde1f9"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: 0.1465}, {at: 0.333333, value: 0.3747}, {at: 0.383333, value: 0.7074}, {at: 0.466667, value: 1.4914}, {at: 0.566667, value: 2.8034}, {at: 0.666667, value: 4.5065}, {at: 0.766667, value: 6.5821}, {at: 0.866667, value: 9.0073}, {at: 0.966667, value: 11.76}, {at: 1.05, value: 14.27}, {at: 1.133333, value: 16.97}, {at: 1.233333, value: 20.43}, {at: 1.333333, value: 24.08}, {at: 1.416667, value: 27.24}, {at: 1.516667, value: 31.15}, {at: 1.933333, value: 47.81}, {at: 2.05, value: 52.3}, {at: 2.15, value: 55.98}, {at: 2.25, value: 59.47}, {at: 2.35, value: 62.73}, {at: 2.45, value: 65.72}, {at: 2.533333, value: 67.99}, {at: 2.616667, value: 70.04}, {at: 2.7, value: 71.84}, {at: 2.783333, value: 73.39}, {at: 2.866667, value: 74.68}, {at: 2.95, value: 75.69}, {at: 3.033333, value: 76.42}, {at: 3.116667, value: 76.85}, {at: 3.2, value: 77}, {at: 3.383333, value: 77}]}
        scale={3.48}
        x={75}
        y={[{at: 0.166667, value: 1683}, {at: 2.766667, value: -1977, ease: 'inOutCubic'}]}
      >
        <Cookie9 id="from" />
        <Cookie12 id="to" />
      </Morph>
    </Group>
    <Group id="r12">
      <Morph
        id="shape"
        fill="#b0bff4"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: 0.1104}, {at: 0.366667, value: 0.4406}, {at: 0.45, value: 0.9882}, {at: 0.533333, value: 1.7489}, {at: 0.616667, value: 2.7171}, {at: 0.7, value: 3.8853}, {at: 0.783333, value: 5.2446}, {at: 0.866667, value: 6.7847}, {at: 0.95, value: 8.4939}, {at: 1.05, value: 10.75}, {at: 1.15, value: 13.21}, {at: 1.25, value: 15.83}, {at: 1.35, value: 18.61}, {at: 1.466667, value: 21.98}, {at: 1.883333, value: 34.53}, {at: 2.066667, value: 39.86}, {at: 2.166667, value: 42.61}, {at: 2.266667, value: 45.22}, {at: 2.35, value: 47.25}, {at: 2.433333, value: 49.15}, {at: 2.533333, value: 51.22}, {at: 2.633333, value: 53.04}, {at: 2.733333, value: 54.61}, {at: 2.833333, value: 55.89}, {at: 2.933333, value: 56.88}, {at: 3.016667, value: 57.47}, {at: 3.116667, value: 57.89}, {at: 3.2, value: 58}, {at: 3.383333, value: 58}]}
        scale={3.17}
        x={214}
        y={[{at: 0.233333, value: 1693}, {at: 2.833333, value: -1967, ease: 'inOutCubic'}]}
      >
        <Cookie9 id="from" />
        <Cookie12 id="to" />
      </Morph>
    </Group>
    <Group id="r13">
      <Morph
        id="shape"
        fill="#e9cdfd"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: 0.1503}, {at: 0.366667, value: 0.6001}, {at: 0.45, value: 1.3459}, {at: 0.533333, value: 2.3821}, {at: 0.616667, value: 3.7008}, {at: 0.7, value: 5.292}, {at: 0.783333, value: 7.1435}, {at: 0.866667, value: 9.2412}, {at: 0.95, value: 11.57}, {at: 1.05, value: 14.64}, {at: 1.15, value: 17.99}, {at: 1.25, value: 21.57}, {at: 1.35, value: 25.34}, {at: 1.466667, value: 29.94}, {at: 1.883333, value: 47.04}, {at: 1.983333, value: 51.05}, {at: 2.066667, value: 54.3}, {at: 2.166667, value: 58.04}, {at: 2.266667, value: 61.59}, {at: 2.35, value: 64.36}, {at: 2.433333, value: 66.94}, {at: 2.533333, value: 69.76}, {at: 2.633333, value: 72.25}, {at: 2.733333, value: 74.38}, {at: 2.833333, value: 76.12}, {at: 2.883333, value: 76.85}, {at: 2.933333, value: 77.47}, {at: 3.016667, value: 78.27}, {at: 3.066667, value: 78.62}, {at: 3.116667, value: 78.85}, {at: 3.2, value: 79}, {at: 3.383333, value: 79}]}
        scale={2.53}
        x={453}
        y={[{at: 0.2, value: 1673}, {at: 2.8, value: -1987, ease: 'inOutCubic'}]}
      >
        <SoftBurst id="from" />
        <Sunny id="to" />
      </Morph>
    </Group>
    <Group id="r14">
      <Morph
        id="shape"
        fill="#e9cdfd"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: -0.0875}, {at: 0.383333, value: -0.4226}, {at: 0.466667, value: -0.891}, {at: 0.566667, value: -1.6748}, {at: 0.666667, value: -2.6922}, {at: 0.766667, value: -3.9321}, {at: 0.866667, value: -5.381}, {at: 0.966667, value: -7.0229}, {at: 1.05, value: -8.5256}, {at: 1.133333, value: -10.14}, {at: 1.233333, value: -12.2}, {at: 1.333333, value: -14.38}, {at: 1.516667, value: -18.61}, {at: 1.933333, value: -28.56}, {at: 2.05, value: -31.24}, {at: 2.15, value: -33.44}, {at: 2.25, value: -35.53}, {at: 2.35, value: -37.47}, {at: 2.45, value: -39.26}, {at: 2.533333, value: -40.62}, {at: 2.616667, value: -41.84}, {at: 2.7, value: -42.92}, {at: 2.783333, value: -43.85}, {at: 2.866667, value: -44.61}, {at: 2.95, value: -45.22}, {at: 3.033333, value: -45.65}, {at: 3.116667, value: -45.91}, {at: 3.2, value: -46}, {at: 3.383333, value: -46}]}
        scale={3.09}
        x={632}
        y={[{at: 0.316667, value: 1648}, {at: 2.916667, value: -2012, ease: 'inOutCubic'}]}
      >
        <SoftBurst id="from" />
        <Sunny id="to" />
      </Morph>
    </Group>
    <Group id="r15">
      <Morph
        id="shape"
        fill="#b0bff4"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: 0.137}, {at: 0.383333, value: 0.6614}, {at: 0.466667, value: 1.3946}, {at: 0.566667, value: 2.6214}, {at: 0.666667, value: 4.2139}, {at: 0.766667, value: 6.1546}, {at: 0.866667, value: 8.4224}, {at: 0.966667, value: 10.99}, {at: 1.05, value: 13.34}, {at: 1.133333, value: 15.87}, {at: 1.233333, value: 19.1}, {at: 1.333333, value: 22.51}, {at: 1.516667, value: 29.13}, {at: 1.933333, value: 44.71}, {at: 2.05, value: 48.9}, {at: 2.15, value: 52.34}, {at: 2.25, value: 55.61}, {at: 2.35, value: 58.66}, {at: 2.45, value: 61.46}, {at: 2.533333, value: 63.58}, {at: 2.616667, value: 65.49}, {at: 2.7, value: 67.18}, {at: 2.783333, value: 68.63}, {at: 2.866667, value: 69.83}, {at: 2.95, value: 70.77}, {at: 3.033333, value: 71.45}, {at: 3.116667, value: 71.86}, {at: 3.2, value: 72}, {at: 3.383333, value: 72}]}
        scale={2.38}
        x={820}
        y={[{at: 0.2, value: 1714}, {at: 2.8, value: -1946, ease: 'inOutCubic'}]}
      >
        <Cookie9 id="from" />
        <Cookie12 id="to" />
      </Morph>
    </Group>
    <Rect
      id="r16"
      fill="{md.sys.color.primary-container}"
      h={147}
      radius={9999}
      rotate={[{at: 0.2, value: -22}, {at: 2.8, value: 22, ease: "inOutSine"}]}
      w={357}
      x={1068}
      y={[{at: 0.283333, value: 1691}, {at: 2.883333, value: -1969, ease: "inOutCubic"}]}
    />
    <Rect
      id="r17"
      fill="{md.sys.color.secondary-container}"
      h={207}
      radius={9999}
      rotate={[{at: 0.2, value: -21}, {at: 2.8, value: 29, ease: "inOutSine"}]}
      w={502}
      x={1303}
      y={[{at: 0.166667, value: 1710}, {at: 2.766667, value: -1950, ease: "inOutCubic"}]}
    />
    <Rect
      id="r18"
      fill="{md.sys.color.tertiary-container}"
      h={346}
      radius={9999}
      w={346}
      x={1417}
      y={[{at: 0.3, value: 1691}, {at: 2.9, value: -1969, ease: "inOutCubic"}]}
    />
    <Group id="r19">
      <Morph
        id="shape"
        fill="#4e5e8c"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: 0.1903}, {at: 0.366667, value: 0.7596}, {at: 0.45, value: 1.7037}, {at: 0.533333, value: 3.0154}, {at: 0.616667, value: 4.6846}, {at: 0.7, value: 6.6987}, {at: 0.783333, value: 9.0424}, {at: 0.866667, value: 11.7}, {at: 0.95, value: 14.64}, {at: 1.05, value: 18.53}, {at: 1.15, value: 22.77}, {at: 1.25, value: 27.3}, {at: 1.35, value: 32.08}, {at: 1.466667, value: 37.9}, {at: 1.583333, value: 43.91}, {at: 1.883333, value: 59.54}, {at: 1.983333, value: 64.62}, {at: 2.066667, value: 68.73}, {at: 2.166667, value: 73.47}, {at: 2.266667, value: 77.96}, {at: 2.35, value: 81.47}, {at: 2.433333, value: 84.73}, {at: 2.483333, value: 86.57}, {at: 2.533333, value: 88.3}, {at: 2.583333, value: 89.93}, {at: 2.633333, value: 91.45}, {at: 2.683333, value: 92.86}, {at: 2.733333, value: 94.15}, {at: 2.783333, value: 95.32}, {at: 2.833333, value: 96.36}, {at: 2.883333, value: 97.28}, {at: 2.933333, value: 98.06}, {at: 3.016667, value: 99.08}, {at: 3.066667, value: 99.51}, {at: 3.116667, value: 99.81}, {at: 3.2, value: 100}, {at: 3.383333, value: 100}]}
        scale={3.11}
        x={1668}
        y={[{at: 0.233333, value: 1700}, {at: 2.833333, value: -1960, ease: 'inOutCubic'}]}
      >
        <SoftBurst id="from" />
        <Sunny id="to" />
      </Morph>
    </Group>
    <Group id="r20">
      <Morph
        id="shape"
        fill="#b0bff4"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: 0.1579}, {at: 0.333333, value: 0.4039}, {at: 0.383333, value: 0.7625}, {at: 0.466667, value: 1.6076}, {at: 0.516667, value: 2.261}, {at: 0.566667, value: 3.0219}, {at: 0.616667, value: 3.8882}, {at: 0.666667, value: 4.8577}, {at: 0.766667, value: 7.0949}, {at: 0.866667, value: 9.7092}, {at: 0.966667, value: 12.67}, {at: 1.05, value: 15.38}, {at: 1.133333, value: 18.29}, {at: 1.233333, value: 22.02}, {at: 1.333333, value: 25.95}, {at: 1.416667, value: 29.37}, {at: 1.516667, value: 33.58}, {at: 1.933333, value: 51.54}, {at: 2.05, value: 56.37}, {at: 2.15, value: 60.34}, {at: 2.25, value: 64.1}, {at: 2.35, value: 67.62}, {at: 2.45, value: 70.84}, {at: 2.533333, value: 73.29}, {at: 2.616667, value: 75.49}, {at: 2.7, value: 77.44}, {at: 2.783333, value: 79.11}, {at: 2.866667, value: 80.5}, {at: 2.95, value: 81.59}, {at: 3.033333, value: 82.37}, {at: 3.116667, value: 82.84}, {at: 3.2, value: 83}, {at: 3.383333, value: 83}]}
        scale={2.75}
        x={1861}
        y={[{at: 0.25, value: 1656}, {at: 2.85, value: -2004, ease: 'inOutCubic'}]}
      >
        <Cookie9 id="from" />
        <Cookie12 id="to" />
      </Morph>
    </Group>
    <Rect
      id="r21"
      fill="{md.sys.color.secondary-container}"
      h={358}
      radius={107}
      rotate={[{at: 0.2, value: 42}, {at: 2.8, value: 115, ease: "inOutSine"}]}
      w={358}
      x={2033}
      y={[{at: 0.216667, value: 1649}, {at: 2.816667, value: -2011, ease: "inOutCubic"}]}
    />
    <Rect
      id="r22"
      fill="{md.sys.color.tertiary-container}"
      h={301}
      radius={9999}
      w={301}
      x={-86}
      y={[{at: 0.283333, value: 1875}, {at: 2.883333, value: -1785, ease: "inOutCubic"}]}
    />
    <Group id="r23">
      <Morph
        id="shape"
        fill="#b0bff4"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: 0.1541}, {at: 0.333333, value: 0.3941}, {at: 0.383333, value: 0.7441}, {at: 0.466667, value: 1.5689}, {at: 0.516667, value: 2.2065}, {at: 0.566667, value: 2.9491}, {at: 0.616667, value: 3.7945}, {at: 0.666667, value: 4.7406}, {at: 0.766667, value: 6.924}, {at: 0.866667, value: 9.4752}, {at: 0.966667, value: 12.37}, {at: 1.05, value: 15.01}, {at: 1.133333, value: 17.85}, {at: 1.233333, value: 21.49}, {at: 1.333333, value: 25.33}, {at: 1.416667, value: 28.66}, {at: 1.516667, value: 32.77}, {at: 1.933333, value: 50.3}, {at: 2.05, value: 55.01}, {at: 2.15, value: 58.89}, {at: 2.25, value: 62.56}, {at: 2.35, value: 65.99}, {at: 2.45, value: 69.14}, {at: 2.533333, value: 71.52}, {at: 2.616667, value: 73.68}, {at: 2.7, value: 75.57}, {at: 2.783333, value: 77.21}, {at: 2.866667, value: 78.56}, {at: 2.95, value: 79.62}, {at: 3.033333, value: 80.38}, {at: 3.116667, value: 80.85}, {at: 3.2, value: 81}, {at: 3.383333, value: 81}]}
        scale={3.51}
        x={153}
        y={[{at: 0.233333, value: 1858}, {at: 2.833333, value: -1802, ease: 'inOutCubic'}]}
      >
        <Cookie9 id="from" />
        <Cookie12 id="to" />
      </Morph>
    </Group>
    <Rect
      id="r24"
      fill="{md.sys.color.secondary-container}"
      h={358}
      radius={107}
      rotate={[{at: 0.2, value: 17}, {at: 2.8, value: 84, ease: "inOutSine"}]}
      w={358}
      x={395}
      y={[{at: 0.25, value: 1871}, {at: 2.85, value: -1789, ease: "inOutCubic"}]}
    />
    <Group id="r25">
      <Morph
        id="shape"
        fill="#b0bff4"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: -0.1846}, {at: 0.333333, value: -0.472}, {at: 0.383333, value: -0.8911}, {at: 0.466667, value: -1.8788}, {at: 0.516667, value: -2.6423}, {at: 0.566667, value: -3.5316}, {at: 0.616667, value: -4.5441}, {at: 0.666667, value: -5.677}, {at: 0.716667, value: -6.9274}, {at: 0.766667, value: -8.2917}, {at: 0.816667, value: -9.7662}, {at: 0.866667, value: -11.35}, {at: 0.966667, value: -14.81}, {at: 1.05, value: -17.98}, {at: 1.133333, value: -21.38}, {at: 1.233333, value: -25.73}, {at: 1.333333, value: -30.33}, {at: 1.416667, value: -34.32}, {at: 1.516667, value: -39.25}, {at: 1.816667, value: -54.41}, {at: 1.933333, value: -60.23}, {at: 2.05, value: -65.88}, {at: 2.15, value: -70.52}, {at: 2.25, value: -74.91}, {at: 2.35, value: -79.02}, {at: 2.45, value: -82.79}, {at: 2.533333, value: -85.65}, {at: 2.616667, value: -88.23}, {at: 2.7, value: -90.5}, {at: 2.783333, value: -92.46}, {at: 2.866667, value: -94.08}, {at: 2.95, value: -95.35}, {at: 3.033333, value: -96.26}, {at: 3.116667, value: -96.82}, {at: 3.2, value: -97}, {at: 3.383333, value: -97}]}
        scale={3.19}
        x={592}
        y={[{at: 0.3, value: 1880}, {at: 2.9, value: -1780, ease: 'inOutCubic'}]}
      >
        <SoftBurst id="from" />
        <Sunny id="to" />
      </Morph>
    </Group>
    <Group id="r26">
      <Morph
        id="shape"
        fill="#e9cdfd"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: 0.1922}, {at: 0.333333, value: 0.4915}, {at: 0.383333, value: 0.9278}, {at: 0.466667, value: 1.9563}, {at: 0.516667, value: 2.7513}, {at: 0.566667, value: 3.6772}, {at: 0.616667, value: 4.7315}, {at: 0.666667, value: 5.9111}, {at: 0.716667, value: 7.2131}, {at: 0.766667, value: 8.6336}, {at: 0.816667, value: 10.17}, {at: 0.866667, value: 11.81}, {at: 0.916667, value: 13.57}, {at: 0.966667, value: 15.42}, {at: 1.05, value: 18.72}, {at: 1.133333, value: 22.26}, {at: 1.233333, value: 26.79}, {at: 1.333333, value: 31.58}, {at: 1.416667, value: 35.74}, {at: 1.516667, value: 40.86}, {at: 1.816667, value: 56.65}, {at: 1.933333, value: 62.72}, {at: 2.05, value: 68.6}, {at: 2.15, value: 73.43}, {at: 2.25, value: 78}, {at: 2.35, value: 82.28}, {at: 2.45, value: 86.21}, {at: 2.533333, value: 89.19}, {at: 2.616667, value: 91.87}, {at: 2.7, value: 94.23}, {at: 2.783333, value: 96.27}, {at: 2.866667, value: 97.95}, {at: 2.95, value: 99.28}, {at: 3.033333, value: 100.23}, {at: 3.116667, value: 100.81}, {at: 3.2, value: 101}, {at: 3.383333, value: 101}]}
        scale={2.72}
        x={756}
        y={[{at: 0.183333, value: 1878}, {at: 2.783333, value: -1782, ease: 'inOutCubic'}]}
      >
        <Cookie9 id="from" />
        <Cookie12 id="to" />
      </Morph>
    </Group>
    <Group id="r27">
      <Morph
        id="shape"
        fill="#dde1f9"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: 0.1484}, {at: 0.333333, value: 0.3795}, {at: 0.383333, value: 0.7165}, {at: 0.466667, value: 1.5108}, {at: 0.516667, value: 2.1248}, {at: 0.566667, value: 2.8398}, {at: 0.666667, value: 4.565}, {at: 0.766667, value: 6.6675}, {at: 0.866667, value: 9.1243}, {at: 0.966667, value: 11.91}, {at: 1.05, value: 14.46}, {at: 1.133333, value: 17.19}, {at: 1.233333, value: 20.69}, {at: 1.333333, value: 24.39}, {at: 1.416667, value: 27.6}, {at: 1.516667, value: 31.56}, {at: 1.933333, value: 48.43}, {at: 2.05, value: 52.98}, {at: 2.15, value: 56.71}, {at: 2.25, value: 60.24}, {at: 2.35, value: 63.54}, {at: 2.45, value: 66.58}, {at: 2.533333, value: 68.88}, {at: 2.616667, value: 70.95}, {at: 2.7, value: 72.77}, {at: 2.783333, value: 74.35}, {at: 2.866667, value: 75.65}, {at: 2.95, value: 76.67}, {at: 3.033333, value: 77.41}, {at: 3.116667, value: 77.85}, {at: 3.2, value: 78}, {at: 3.383333, value: 78}]}
        scale={3.36}
        x={946}
        y={[{at: 0.183333, value: 1846}, {at: 2.783333, value: -1814, ease: 'inOutCubic'}]}
      >
        <SoftBurst id="from" />
        <Sunny id="to" />
      </Morph>
    </Group>
    <Group id="r28">
      <Morph
        id="shape"
        fill="#dde1f9"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.233333, value: 0.0362}, {at: 0.283333, value: 0.2264}, {at: 0.333333, value: 0.579}, {at: 0.383333, value: 1.0932}, {at: 0.416667, value: 1.525}, {at: 0.466667, value: 2.3049}, {at: 0.516667, value: 3.2416}, {at: 0.566667, value: 4.3326}, {at: 0.616667, value: 5.5747}, {at: 0.666667, value: 6.9646}, {at: 0.716667, value: 8.4985}, {at: 0.766667, value: 10.17}, {at: 0.816667, value: 11.98}, {at: 0.866667, value: 13.92}, {at: 0.916667, value: 15.98}, {at: 0.966667, value: 18.17}, {at: 1.05, value: 22.06}, {at: 1.133333, value: 26.23}, {at: 1.233333, value: 31.57}, {at: 1.333333, value: 37.21}, {at: 1.416667, value: 42.1}, {at: 1.516667, value: 48.15}, {at: 1.816667, value: 66.75}, {at: 1.933333, value: 73.89}, {at: 2.05, value: 80.82}, {at: 2.15, value: 86.51}, {at: 2.25, value: 91.91}, {at: 2.35, value: 96.94}, {at: 2.4, value: 99.31}, {at: 2.45, value: 101.57}, {at: 2.533333, value: 105.08}, {at: 2.616667, value: 108.24}, {at: 2.7, value: 111.03}, {at: 2.783333, value: 113.43}, {at: 2.833333, value: 114.67}, {at: 2.866667, value: 115.41}, {at: 2.916667, value: 116.4}, {at: 2.95, value: 116.97}, {at: 3, value: 117.7}, {at: 3.033333, value: 118.1}, {at: 3.083333, value: 118.56}, {at: 3.116667, value: 118.77}, {at: 3.166667, value: 118.96}, {at: 3.2, value: 119}, {at: 3.383333, value: 119}]}
        scale={2.37}
        x={1189}
        y={[{at: 0.183333, value: 1906}, {at: 2.783333, value: -1754, ease: 'inOutCubic'}]}
      >
        <SoftBurst id="from" />
        <Sunny id="to" />
      </Morph>
    </Group>
    <Rect
      id="r29"
      fill="{md.sys.color.tertiary}"
      h={171}
      radius={9999}
      rotate={[{at: 0.2, value: -16}, {at: 2.8, value: -34, ease: "inOutSine"}]}
      w={414}
      x={1393}
      y={[{at: 0.25, value: 1859}, {at: 2.85, value: -1801, ease: "inOutCubic"}]}
    />
    <Rect
      id="r30"
      fill="{md.sys.color.secondary-container}"
      h={192}
      radius={9999}
      rotate={[{at: 0.2, value: 5}, {at: 2.8, value: 21, ease: "inOutSine"}]}
      w={466}
      x={1531}
      y={[{at: 0.3, value: 1842}, {at: 2.9, value: -1818, ease: "inOutCubic"}]}
    />
    <Rect
      id="r31"
      fill="{md.sys.color.tertiary-container}"
      h={327}
      radius={98}
      rotate={[{at: 0.2, value: 13}, {at: 2.8, value: -115, ease: "inOutSine"}]}
      w={327}
      x={1714}
      y={[{at: 0.25, value: 1889}, {at: 2.85, value: -1771, ease: "inOutCubic"}]}
    />
    <Group id="r32">
      <Morph
        id="shape"
        fill="#e9cdfd"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: 0.1027}, {at: 0.383333, value: 0.4961}, {at: 0.466667, value: 1.0459}, {at: 0.566667, value: 1.966}, {at: 0.666667, value: 3.1604}, {at: 0.766667, value: 4.616}, {at: 0.866667, value: 6.3168}, {at: 0.966667, value: 8.2442}, {at: 1.05, value: 10.01}, {at: 1.133333, value: 11.9}, {at: 1.233333, value: 14.32}, {at: 1.333333, value: 16.89}, {at: 1.516667, value: 21.85}, {at: 1.933333, value: 33.53}, {at: 2.05, value: 36.68}, {at: 2.15, value: 39.26}, {at: 2.25, value: 41.71}, {at: 2.35, value: 43.99}, {at: 2.45, value: 46.09}, {at: 2.533333, value: 47.68}, {at: 2.616667, value: 49.12}, {at: 2.7, value: 50.38}, {at: 2.783333, value: 51.47}, {at: 2.866667, value: 52.37}, {at: 2.95, value: 53.08}, {at: 3.033333, value: 53.59}, {at: 3.116667, value: 53.9}, {at: 3.2, value: 54}, {at: 3.383333, value: 54}]}
        scale={3.33}
        x={1940}
        y={[{at: 0.3, value: 1883}, {at: 2.9, value: -1777, ease: 'inOutCubic'}]}
      >
        <Cookie9 id="from" />
        <Cookie12 id="to" />
      </Morph>
    </Group>
    <Rect
      id="r33"
      fill="{md.sys.color.primary-container}"
      h={307}
      radius={9999}
      w={307}
      x={98}
      y={[{at: 0.166667, value: 2104}, {at: 2.766667, value: -1556, ease: "inOutCubic"}]}
    />
    <Rect
      id="r34"
      fill="{md.sys.color.primary-container}"
      h={207}
      radius={9999}
      rotate={[{at: 0.2, value: -21}, {at: 2.8, value: 33, ease: "inOutSine"}]}
      w={501}
      x={247}
      y={[{at: 0.283333, value: 2079}, {at: 2.883333, value: -1581, ease: "inOutCubic"}]}
    />
    <Rect
      id="r35"
      fill="{md.sys.color.primary-container}"
      h={352}
      radius={105}
      rotate={[{at: 0.2, value: 5}, {at: 2.8, value: -117, ease: "inOutSine"}]}
      w={352}
      x={430}
      y={[{at: 0.3, value: 2110}, {at: 2.9, value: -1550, ease: "inOutCubic"}]}
    />
    <Rect
      id="r36"
      fill="{md.sys.color.secondary-container}"
      h={313}
      radius={93}
      rotate={[{at: 0.2, value: 40}, {at: 2.8, value: -81, ease: "inOutSine"}]}
      w={313}
      x={654}
      y={[{at: 0.233333, value: 2034}, {at: 2.833333, value: -1626, ease: "inOutCubic"}]}
    />
    <Rect
      id="r37"
      fill="{md.sys.color.primary-container}"
      h={287}
      radius={86}
      rotate={[{at: 0.2, value: 24}, {at: 2.8, value: 88, ease: "inOutSine"}]}
      w={287}
      x={882}
      y={[{at: 0.233333, value: 2082}, {at: 2.833333, value: -1578, ease: "inOutCubic"}]}
    />
    <Group id="r38">
      <Morph
        id="shape"
        fill="#dde1f9"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: 0.0799}, {at: 0.366667, value: 0.319}, {at: 0.45, value: 0.7156}, {at: 0.533333, value: 1.2665}, {at: 0.616667, value: 1.9675}, {at: 0.7, value: 2.8135}, {at: 0.783333, value: 3.7978}, {at: 0.866667, value: 4.9131}, {at: 0.95, value: 6.1508}, {at: 1.05, value: 7.7843}, {at: 1.15, value: 9.5626}, {at: 1.25, value: 11.47}, {at: 1.466667, value: 15.92}, {at: 1.883333, value: 25.01}, {at: 2.066667, value: 28.87}, {at: 2.166667, value: 30.86}, {at: 2.266667, value: 32.74}, {at: 2.35, value: 34.22}, {at: 2.433333, value: 35.59}, {at: 2.533333, value: 37.09}, {at: 2.633333, value: 38.41}, {at: 2.733333, value: 39.54}, {at: 2.833333, value: 40.47}, {at: 2.933333, value: 41.19}, {at: 3.016667, value: 41.61}, {at: 3.116667, value: 41.92}, {at: 3.2, value: 42}, {at: 3.383333, value: 42}]}
        scale={3.07}
        x={1030}
        y={[{at: 0.233333, value: 2110}, {at: 2.833333, value: -1550, ease: 'inOutCubic'}]}
      >
        <Cookie9 id="from" />
        <Cookie12 id="to" />
      </Morph>
    </Group>
    <Rect
      id="r39"
      fill="{md.sys.color.secondary-container}"
      h={266}
      radius={79}
      rotate={[{at: 0.2, value: 28}, {at: 2.8, value: -119, ease: "inOutSine"}]}
      w={266}
      x={1250}
      y={[{at: 0.216667, value: 2073}, {at: 2.816667, value: -1587, ease: "inOutCubic"}]}
    />
    <Group id="r40">
      <Morph
        id="shape"
        fill="#6c567f"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: -0.1922}, {at: 0.333333, value: -0.4915}, {at: 0.383333, value: -0.9278}, {at: 0.466667, value: -1.9563}, {at: 0.516667, value: -2.7513}, {at: 0.566667, value: -3.6772}, {at: 0.616667, value: -4.7315}, {at: 0.666667, value: -5.9111}, {at: 0.716667, value: -7.2131}, {at: 0.766667, value: -8.6336}, {at: 0.816667, value: -10.17}, {at: 0.866667, value: -11.81}, {at: 0.916667, value: -13.57}, {at: 0.966667, value: -15.42}, {at: 1.05, value: -18.72}, {at: 1.133333, value: -22.26}, {at: 1.233333, value: -26.79}, {at: 1.333333, value: -31.58}, {at: 1.416667, value: -35.74}, {at: 1.516667, value: -40.86}, {at: 1.816667, value: -56.65}, {at: 1.933333, value: -62.72}, {at: 2.05, value: -68.6}, {at: 2.15, value: -73.43}, {at: 2.25, value: -78}, {at: 2.35, value: -82.28}, {at: 2.45, value: -86.21}, {at: 2.533333, value: -89.19}, {at: 2.616667, value: -91.87}, {at: 2.7, value: -94.23}, {at: 2.783333, value: -96.27}, {at: 2.866667, value: -97.95}, {at: 2.95, value: -99.28}, {at: 3.033333, value: -100.23}, {at: 3.116667, value: -100.81}, {at: 3.2, value: -101}, {at: 3.383333, value: -101}]}
        scale={2.64}
        x={1441}
        y={[{at: 0.283333, value: 2071}, {at: 2.883333, value: -1589, ease: 'inOutCubic'}]}
      >
        <Cookie9 id="from" />
        <Cookie12 id="to" />
      </Morph>
    </Group>
    <Rect
      id="r41"
      fill="{md.sys.color.primary-container}"
      h={351}
      radius={9999}
      w={351}
      x={1678}
      y={[{at: 0.266667, value: 2105}, {at: 2.866667, value: -1555, ease: "inOutCubic"}]}
    />
    <Group id="r42">
      <Morph
        id="shape"
        fill="#dde1f9"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: 0.2017}, {at: 0.333333, value: 0.5158}, {at: 0.383333, value: 0.9738}, {at: 0.466667, value: 2.0531}, {at: 0.516667, value: 2.8875}, {at: 0.566667, value: 3.8593}, {at: 0.616667, value: 4.9657}, {at: 0.666667, value: 6.2038}, {at: 0.716667, value: 7.5701}, {at: 0.766667, value: 9.061}, {at: 0.816667, value: 10.67}, {at: 0.866667, value: 12.4}, {at: 0.916667, value: 14.24}, {at: 0.966667, value: 16.18}, {at: 1.05, value: 19.65}, {at: 1.133333, value: 23.36}, {at: 1.233333, value: 28.12}, {at: 1.333333, value: 33.15}, {at: 1.416667, value: 37.5}, {at: 1.516667, value: 42.89}, {at: 1.816667, value: 59.46}, {at: 1.933333, value: 65.82}, {at: 2.05, value: 71.99}, {at: 2.15, value: 77.06}, {at: 2.25, value: 81.87}, {at: 2.35, value: 86.35}, {at: 2.45, value: 90.48}, {at: 2.533333, value: 93.6}, {at: 2.616667, value: 96.42}, {at: 2.7, value: 98.9}, {at: 2.783333, value: 101.03}, {at: 2.866667, value: 102.8}, {at: 2.95, value: 104.19}, {at: 3.033333, value: 105.19}, {at: 3.116667, value: 105.8}, {at: 3.2, value: 106}, {at: 3.383333, value: 106}]}
        scale={3.05}
        x={1844}
        y={[{at: 0.233333, value: 2053}, {at: 2.833333, value: -1607, ease: 'inOutCubic'}]}
      >
        <SoftBurst id="from" />
        <Sunny id="to" />
      </Morph>
    </Group>
    <Group id="r43">
      <Morph
        id="shape"
        fill="#dde1f9"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: 0.1446}, {at: 0.333333, value: 0.3698}, {at: 0.383333, value: 0.6982}, {at: 0.466667, value: 1.4721}, {at: 0.566667, value: 2.767}, {at: 0.666667, value: 4.448}, {at: 0.766667, value: 6.4966}, {at: 0.866667, value: 8.8903}, {at: 0.966667, value: 11.6}, {at: 1.05, value: 14.09}, {at: 1.133333, value: 16.75}, {at: 1.233333, value: 20.16}, {at: 1.333333, value: 23.76}, {at: 1.516667, value: 30.75}, {at: 1.933333, value: 47.19}, {at: 2.05, value: 51.62}, {at: 2.15, value: 55.25}, {at: 2.25, value: 58.7}, {at: 2.35, value: 61.91}, {at: 2.45, value: 64.87}, {at: 2.533333, value: 67.11}, {at: 2.616667, value: 69.13}, {at: 2.7, value: 70.91}, {at: 2.783333, value: 72.44}, {at: 2.866667, value: 73.71}, {at: 2.95, value: 74.71}, {at: 3.033333, value: 75.42}, {at: 3.116667, value: 75.86}, {at: 3.2, value: 76}, {at: 3.383333, value: 76}]}
        scale={2.34}
        x={2092}
        y={[{at: 0.266667, value: 2111}, {at: 2.866667, value: -1549, ease: 'inOutCubic'}]}
      >
        <SoftBurst id="from" />
        <Sunny id="to" />
      </Morph>
    </Group>
    <Group id="r44">
      <Morph
        id="shape"
        fill="#dde1f9"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.233333, value: 0.035}, {at: 0.283333, value: 0.2188}, {at: 0.333333, value: 0.5596}, {at: 0.383333, value: 1.0564}, {at: 0.416667, value: 1.4737}, {at: 0.466667, value: 2.2275}, {at: 0.516667, value: 3.1327}, {at: 0.566667, value: 4.1869}, {at: 0.616667, value: 5.3873}, {at: 0.666667, value: 6.7305}, {at: 0.716667, value: 8.2129}, {at: 0.766667, value: 9.8303}, {at: 0.816667, value: 11.58}, {at: 0.866667, value: 13.45}, {at: 0.916667, value: 15.45}, {at: 0.966667, value: 17.56}, {at: 1.05, value: 21.31}, {at: 1.133333, value: 25.35}, {at: 1.233333, value: 30.51}, {at: 1.333333, value: 35.96}, {at: 1.416667, value: 40.69}, {at: 1.516667, value: 46.53}, {at: 1.816667, value: 64.51}, {at: 1.933333, value: 71.41}, {at: 2.05, value: 78.11}, {at: 2.15, value: 83.6}, {at: 2.25, value: 88.82}, {at: 2.35, value: 93.69}, {at: 2.4, value: 95.98}, {at: 2.45, value: 98.16}, {at: 2.533333, value: 101.55}, {at: 2.616667, value: 104.6}, {at: 2.7, value: 107.3}, {at: 2.783333, value: 109.61}, {at: 2.866667, value: 111.53}, {at: 2.916667, value: 112.49}, {at: 2.95, value: 113.04}, {at: 3, value: 113.74}, {at: 3.033333, value: 114.13}, {at: 3.083333, value: 114.57}, {at: 3.116667, value: 114.78}, {at: 3.166667, value: 114.96}, {at: 3.2, value: 115}, {at: 3.383333, value: 115}]}
        scale={2.36}
        x={-22}
        y={[{at: 0.216667, value: 2275}, {at: 2.816667, value: -1385, ease: 'inOutCubic'}]}
      >
        <Cookie9 id="from" />
        <Cookie12 id="to" />
      </Morph>
    </Group>
    <Group id="r45">
      <Morph
        id="shape"
        fill="#dde1f9"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: -0.2074}, {at: 0.366667, value: -0.828}, {at: 0.45, value: -1.857}, {at: 0.533333, value: -3.2868}, {at: 0.616667, value: -5.1062}, {at: 0.7, value: -7.3016}, {at: 0.783333, value: -9.8562}, {at: 0.866667, value: -12.75}, {at: 0.95, value: -15.96}, {at: 1.05, value: -20.2}, {at: 1.15, value: -24.82}, {at: 1.25, value: -29.76}, {at: 1.35, value: -34.97}, {at: 1.466667, value: -41.32}, {at: 1.583333, value: -47.86}, {at: 1.883333, value: -64.9}, {at: 1.983333, value: -70.43}, {at: 2.066667, value: -74.92}, {at: 2.166667, value: -80.09}, {at: 2.266667, value: -84.98}, {at: 2.35, value: -88.8}, {at: 2.433333, value: -92.36}, {at: 2.483333, value: -94.36}, {at: 2.533333, value: -96.25}, {at: 2.583333, value: -98.03}, {at: 2.633333, value: -99.68}, {at: 2.683333, value: -101.22}, {at: 2.733333, value: -102.62}, {at: 2.783333, value: -103.89}, {at: 2.833333, value: -105.03}, {at: 2.883333, value: -106.03}, {at: 2.933333, value: -106.89}, {at: 3.016667, value: -108}, {at: 3.066667, value: -108.47}, {at: 3.116667, value: -108.79}, {at: 3.2, value: -109}, {at: 3.383333, value: -109}]}
        scale={3.46}
        x={126}
        y={[{at: 0.25, value: 2236}, {at: 2.85, value: -1424, ease: 'inOutCubic'}]}
      >
        <Cookie9 id="from" />
        <Cookie12 id="to" />
      </Morph>
    </Group>
    <Rect
      id="r46"
      fill="{md.sys.color.tertiary}"
      h={339}
      radius={101}
      rotate={[{at: 0.2, value: 30}, {at: 2.8, value: 89, ease: "inOutSine"}]}
      w={339}
      x={334}
      y={[{at: 0.233333, value: 2233}, {at: 2.833333, value: -1427, ease: "inOutCubic"}]}
    />
    <Rect
      id="r47"
      fill="{md.sys.color.secondary-container}"
      h={246}
      radius={9999}
      w={246}
      x={560}
      y={[{at: 0.2, value: 2257}, {at: 2.8, value: -1403, ease: "inOutCubic"}]}
    />
    <Group id="r48">
      <Morph
        id="shape"
        fill="#6c567f"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: -0.1161}, {at: 0.383333, value: -0.5604}, {at: 0.466667, value: -1.1815}, {at: 0.566667, value: -2.2209}, {at: 0.666667, value: -3.5701}, {at: 0.766667, value: -5.2144}, {at: 0.866667, value: -7.1356}, {at: 0.966667, value: -9.3129}, {at: 1.05, value: -11.31}, {at: 1.133333, value: -13.44}, {at: 1.233333, value: -16.18}, {at: 1.333333, value: -19.07}, {at: 1.516667, value: -24.68}, {at: 1.933333, value: -37.88}, {at: 2.05, value: -41.43}, {at: 2.15, value: -44.35}, {at: 2.25, value: -47.11}, {at: 2.35, value: -49.69}, {at: 2.45, value: -52.07}, {at: 2.533333, value: -53.86}, {at: 2.616667, value: -55.48}, {at: 2.7, value: -56.91}, {at: 2.783333, value: -58.14}, {at: 2.866667, value: -59.16}, {at: 2.95, value: -59.96}, {at: 3.033333, value: -60.54}, {at: 3.116667, value: -60.88}, {at: 3.2, value: -61}, {at: 3.383333, value: -61}]}
        scale={3.5}
        x={784}
        y={[{at: 0.283333, value: 2268}, {at: 2.883333, value: -1392, ease: 'inOutCubic'}]}
      >
        <SoftBurst id="from" />
        <Sunny id="to" />
      </Morph>
    </Group>
    <Rect
      id="r49"
      fill="{md.sys.color.tertiary-container}"
      h={269}
      radius={80}
      rotate={[{at: 0.2, value: 14}, {at: 2.8, value: -48, ease: "inOutSine"}]}
      w={269}
      x={971}
      y={[{at: 0.216667, value: 2302}, {at: 2.816667, value: -1358, ease: "inOutCubic"}]}
    />
    <Group id="r50">
      <Morph
        id="shape"
        fill="#dde1f9"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: 0.0913}, {at: 0.383333, value: 0.4409}, {at: 0.466667, value: 0.9297}, {at: 0.566667, value: 1.7476}, {at: 0.666667, value: 2.8093}, {at: 0.766667, value: 4.1031}, {at: 0.866667, value: 5.6149}, {at: 0.966667, value: 7.3282}, {at: 1.05, value: 8.8963}, {at: 1.133333, value: 10.58}, {at: 1.233333, value: 12.73}, {at: 1.333333, value: 15.01}, {at: 1.516667, value: 19.42}, {at: 1.933333, value: 29.81}, {at: 2.05, value: 32.6}, {at: 2.15, value: 34.9}, {at: 2.25, value: 37.07}, {at: 2.35, value: 39.1}, {at: 2.45, value: 40.97}, {at: 2.533333, value: 42.39}, {at: 2.616667, value: 43.66}, {at: 2.7, value: 44.78}, {at: 2.783333, value: 45.75}, {at: 2.866667, value: 46.55}, {at: 2.95, value: 47.18}, {at: 3.033333, value: 47.64}, {at: 3.116667, value: 47.91}, {at: 3.2, value: 48}, {at: 3.383333, value: 48}]}
        scale={2.36}
        x={1144}
        y={[{at: 0.2, value: 2242}, {at: 2.8, value: -1418, ease: 'inOutCubic'}]}
      >
        <Cookie9 id="from" />
        <Cookie12 id="to" />
      </Morph>
    </Group>
    <Group id="r51">
      <Morph
        id="shape"
        fill="#dde1f9"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: -0.1085}, {at: 0.383333, value: -0.5236}, {at: 0.466667, value: -1.104}, {at: 0.566667, value: -2.0753}, {at: 0.666667, value: -3.336}, {at: 0.766667, value: -4.8724}, {at: 0.866667, value: -6.6677}, {at: 0.966667, value: -8.7022}, {at: 1.05, value: -10.56}, {at: 1.133333, value: -12.56}, {at: 1.233333, value: -15.12}, {at: 1.333333, value: -17.82}, {at: 1.516667, value: -23.06}, {at: 1.933333, value: -35.39}, {at: 2.05, value: -38.71}, {at: 2.15, value: -41.44}, {at: 2.25, value: -44.02}, {at: 2.35, value: -46.44}, {at: 2.45, value: -48.65}, {at: 2.533333, value: -50.33}, {at: 2.616667, value: -51.85}, {at: 2.7, value: -53.18}, {at: 2.783333, value: -54.33}, {at: 2.866667, value: -55.28}, {at: 2.95, value: -56.03}, {at: 3.033333, value: -56.57}, {at: 3.116667, value: -56.89}, {at: 3.2, value: -57}, {at: 3.383333, value: -57}]}
        scale={2.61}
        x={1361}
        y={[{at: 0.183333, value: 2294}, {at: 2.783333, value: -1366, ease: 'inOutCubic'}]}
      >
        <Cookie9 id="from" />
        <Cookie12 id="to" />
      </Morph>
    </Group>
    <Rect
      id="r52"
      fill="{md.sys.color.tertiary-container}"
      h={171}
      radius={9999}
      rotate={[{at: 0.2, value: 9}, {at: 2.8, value: -16, ease: "inOutSine"}]}
      w={415}
      x={1547}
      y={[{at: 0.216667, value: 2288}, {at: 2.816667, value: -1372, ease: "inOutCubic"}]}
    />
    <Group id="r53">
      <Morph
        id="shape"
        fill="#dde1f9"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: 0.0894}, {at: 0.383333, value: 0.4318}, {at: 0.466667, value: 0.9104}, {at: 0.566667, value: 1.7112}, {at: 0.666667, value: 2.7507}, {at: 0.766667, value: 4.0176}, {at: 0.866667, value: 5.498}, {at: 0.966667, value: 7.1755}, {at: 1.05, value: 8.711}, {at: 1.133333, value: 10.36}, {at: 1.233333, value: 12.47}, {at: 1.333333, value: 14.7}, {at: 1.516667, value: 19.02}, {at: 1.933333, value: 29.19}, {at: 2.05, value: 31.92}, {at: 2.15, value: 34.17}, {at: 2.25, value: 36.3}, {at: 2.35, value: 38.29}, {at: 2.45, value: 40.12}, {at: 2.533333, value: 41.5}, {at: 2.616667, value: 42.75}, {at: 2.7, value: 43.85}, {at: 2.783333, value: 44.8}, {at: 2.866667, value: 45.58}, {at: 2.95, value: 46.2}, {at: 3.033333, value: 46.64}, {at: 3.116667, value: 46.91}, {at: 3.2, value: 47}, {at: 3.383333, value: 47}]}
        scale={3.27}
        x={1737}
        y={[{at: 0.266667, value: 2237}, {at: 2.866667, value: -1423, ease: 'inOutCubic'}]}
      >
        <Cookie9 id="from" />
        <Cookie12 id="to" />
      </Morph>
    </Group>
    <Group id="r54">
      <Morph
        id="shape"
        fill="#4e5e8c"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: -0.078}, {at: 0.366667, value: -0.3114}, {at: 0.45, value: -0.6985}, {at: 0.533333, value: -1.2363}, {at: 0.616667, value: -1.9207}, {at: 0.7, value: -2.7465}, {at: 0.783333, value: -3.7074}, {at: 0.866667, value: -4.7961}, {at: 0.95, value: -6.0043}, {at: 1.05, value: -7.5989}, {at: 1.15, value: -9.3349}, {at: 1.25, value: -11.19}, {at: 1.466667, value: -15.54}, {at: 1.883333, value: -24.41}, {at: 2.066667, value: -28.18}, {at: 2.166667, value: -30.12}, {at: 2.266667, value: -31.96}, {at: 2.433333, value: -34.74}, {at: 2.533333, value: -36.2}, {at: 2.633333, value: -37.5}, {at: 2.733333, value: -38.6}, {at: 2.833333, value: -39.51}, {at: 2.933333, value: -40.21}, {at: 3.016667, value: -40.62}, {at: 3.116667, value: -40.92}, {at: 3.2, value: -41}, {at: 3.383333, value: -41}]}
        scale={3.32}
        x={1983}
        y={[{at: 0.283333, value: 2305}, {at: 2.883333, value: -1355, ease: 'inOutCubic'}]}
      >
        <Cookie9 id="from" />
        <Cookie12 id="to" />
      </Morph>
    </Group>
    <Rect
      id="r55"
      fill="{md.sys.color.secondary-container}"
      h={355}
      radius={9999}
      w={355}
      x={65}
      y={[{at: 0.216667, value: 2441}, {at: 2.816667, value: -1219, ease: "inOutCubic"}]}
    />
    <Rect
      id="r56"
      fill="{md.sys.color.primary-container}"
      h={222}
      radius={9999}
      rotate={[{at: 0.2, value: -26}, {at: 2.8, value: -25, ease: "inOutSine"}]}
      w={538}
      x={227}
      y={[{at: 0.183333, value: 2467}, {at: 2.783333, value: -1193, ease: "inOutCubic"}]}
    />
    <Rect
      id="r57"
      fill="{md.sys.color.tertiary}"
      h={302}
      radius={9999}
      w={302}
      x={480}
      y={[{at: 0.216667, value: 2460}, {at: 2.816667, value: -1200, ease: "inOutCubic"}]}
    />
    <Group id="r58">
      <Morph
        id="shape"
        fill="#b0bff4"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: -0.1579}, {at: 0.333333, value: -0.4039}, {at: 0.383333, value: -0.7625}, {at: 0.466667, value: -1.6076}, {at: 0.516667, value: -2.261}, {at: 0.566667, value: -3.0219}, {at: 0.616667, value: -3.8882}, {at: 0.666667, value: -4.8577}, {at: 0.766667, value: -7.0949}, {at: 0.866667, value: -9.7092}, {at: 0.966667, value: -12.67}, {at: 1.05, value: -15.38}, {at: 1.133333, value: -18.29}, {at: 1.233333, value: -22.02}, {at: 1.333333, value: -25.95}, {at: 1.416667, value: -29.37}, {at: 1.516667, value: -33.58}, {at: 1.933333, value: -51.54}, {at: 2.05, value: -56.37}, {at: 2.15, value: -60.34}, {at: 2.25, value: -64.1}, {at: 2.35, value: -67.62}, {at: 2.45, value: -70.84}, {at: 2.533333, value: -73.29}, {at: 2.616667, value: -75.49}, {at: 2.7, value: -77.44}, {at: 2.783333, value: -79.11}, {at: 2.866667, value: -80.5}, {at: 2.95, value: -81.59}, {at: 3.033333, value: -82.37}, {at: 3.116667, value: -82.84}, {at: 3.2, value: -83}, {at: 3.383333, value: -83}]}
        scale={2.75}
        x={657}
        y={[{at: 0.166667, value: 2488}, {at: 2.766667, value: -1172, ease: 'inOutCubic'}]}
      >
        <SoftBurst id="from" />
        <Sunny id="to" />
      </Morph>
    </Group>
    <Group id="r59">
      <Morph
        id="shape"
        fill="#b0bff4"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: 0.1332}, {at: 0.383333, value: 0.643}, {at: 0.466667, value: 1.3558}, {at: 0.566667, value: 2.5486}, {at: 0.666667, value: 4.0968}, {at: 0.766667, value: 5.9837}, {at: 0.866667, value: 8.1884}, {at: 0.966667, value: 10.69}, {at: 1.05, value: 12.97}, {at: 1.133333, value: 15.43}, {at: 1.233333, value: 18.57}, {at: 1.333333, value: 21.89}, {at: 1.516667, value: 28.32}, {at: 1.933333, value: 43.47}, {at: 2.05, value: 47.54}, {at: 2.15, value: 50.89}, {at: 2.25, value: 54.06}, {at: 2.35, value: 57.03}, {at: 2.45, value: 59.75}, {at: 2.533333, value: 61.81}, {at: 2.616667, value: 63.67}, {at: 2.7, value: 65.31}, {at: 2.783333, value: 66.72}, {at: 2.866667, value: 67.89}, {at: 2.95, value: 68.81}, {at: 3.033333, value: 69.47}, {at: 3.116667, value: 69.87}, {at: 3.2, value: 70}, {at: 3.383333, value: 70}]}
        scale={2.53}
        x={820}
        y={[{at: 0.283333, value: 2503}, {at: 2.883333, value: -1157, ease: 'inOutCubic'}]}
      >
        <SoftBurst id="from" />
        <Sunny id="to" />
      </Morph>
    </Group>
    <Rect
      id="r60"
      fill="{md.sys.color.tertiary-container}"
      h={257}
      radius={77}
      rotate={[{at: 0.2, value: 24}, {at: 2.8, value: -109, ease: "inOutSine"}]}
      w={257}
      x={1059}
      y={[{at: 0.266667, value: 2489}, {at: 2.866667, value: -1171, ease: "inOutCubic"}]}
    />
    <Rect
      id="r61"
      fill="{md.sys.color.secondary-container}"
      h={287}
      radius={86}
      rotate={[{at: 0.2, value: 13}, {at: 2.8, value: -102, ease: "inOutSine"}]}
      w={287}
      x={1216}
      y={[{at: 0.266667, value: 2449}, {at: 2.866667, value: -1211, ease: "inOutCubic"}]}
    />
    <Rect
      id="r62"
      fill="{md.sys.color.tertiary-container}"
      h={290}
      radius={87}
      rotate={[{at: 0.2, value: 24}, {at: 2.8, value: 89, ease: "inOutSine"}]}
      w={290}
      x={1427}
      y={[{at: 0.183333, value: 2509}, {at: 2.783333, value: -1151, ease: "inOutCubic"}]}
    />
    <Group id="r63">
      <Morph
        id="shape"
        fill="#dde1f9"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: 0.2017}, {at: 0.333333, value: 0.5158}, {at: 0.383333, value: 0.9738}, {at: 0.466667, value: 2.0531}, {at: 0.516667, value: 2.8875}, {at: 0.566667, value: 3.8593}, {at: 0.616667, value: 4.9657}, {at: 0.666667, value: 6.2038}, {at: 0.716667, value: 7.5701}, {at: 0.766667, value: 9.061}, {at: 0.816667, value: 10.67}, {at: 0.866667, value: 12.4}, {at: 0.916667, value: 14.24}, {at: 0.966667, value: 16.18}, {at: 1.05, value: 19.65}, {at: 1.133333, value: 23.36}, {at: 1.233333, value: 28.12}, {at: 1.333333, value: 33.15}, {at: 1.416667, value: 37.5}, {at: 1.516667, value: 42.89}, {at: 1.816667, value: 59.46}, {at: 1.933333, value: 65.82}, {at: 2.05, value: 71.99}, {at: 2.15, value: 77.06}, {at: 2.25, value: 81.87}, {at: 2.35, value: 86.35}, {at: 2.45, value: 90.48}, {at: 2.533333, value: 93.6}, {at: 2.616667, value: 96.42}, {at: 2.7, value: 98.9}, {at: 2.783333, value: 101.03}, {at: 2.866667, value: 102.8}, {at: 2.95, value: 104.19}, {at: 3.033333, value: 105.19}, {at: 3.116667, value: 105.8}, {at: 3.2, value: 106}, {at: 3.383333, value: 106}]}
        scale={3.4}
        x={1627}
        y={[{at: 0.3, value: 2475}, {at: 2.9, value: -1185, ease: 'inOutCubic'}]}
      >
        <SoftBurst id="from" />
        <Sunny id="to" />
      </Morph>
    </Group>
    <Group id="r64">
      <Morph
        id="shape"
        fill="#b0bff4"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: -0.0837}, {at: 0.383333, value: -0.4042}, {at: 0.466667, value: -0.8522}, {at: 0.566667, value: -1.602}, {at: 0.666667, value: -2.5752}, {at: 0.766667, value: -3.7612}, {at: 0.866667, value: -5.147}, {at: 0.966667, value: -6.7175}, {at: 1.05, value: -8.155}, {at: 1.133333, value: -9.6978}, {at: 1.233333, value: -11.67}, {at: 1.333333, value: -13.76}, {at: 1.516667, value: -17.8}, {at: 1.933333, value: -27.32}, {at: 2.15, value: -31.99}, {at: 2.25, value: -33.98}, {at: 2.35, value: -35.85}, {at: 2.45, value: -37.56}, {at: 2.533333, value: -38.85}, {at: 2.616667, value: -40.02}, {at: 2.7, value: -41.05}, {at: 2.783333, value: -41.94}, {at: 2.866667, value: -42.67}, {at: 2.95, value: -43.25}, {at: 3.033333, value: -43.67}, {at: 3.116667, value: -43.92}, {at: 3.2, value: -44}, {at: 3.383333, value: -44}]}
        scale={2.76}
        x={1814}
        y={[{at: 0.2, value: 2505}, {at: 2.8, value: -1155, ease: 'inOutCubic'}]}
      >
        <Cookie9 id="from" />
        <Cookie12 id="to" />
      </Morph>
    </Group>
    <Rect
      id="r65"
      fill="{md.sys.color.primary-container}"
      h={148}
      radius={9999}
      rotate={[{at: 0.2, value: -30}, {at: 2.8, value: 28, ease: "inOutSine"}]}
      w={360}
      x={2014}
      y={[{at: 0.216667, value: 2453}, {at: 2.816667, value: -1207, ease: "inOutCubic"}]}
    />
    <Rect
      id="r66"
      fill="{md.sys.color.primary-container}"
      h={339}
      radius={9999}
      w={339}
      x={-36}
      y={[{at: 0.183333, value: 2688}, {at: 2.783333, value: -972, ease: "inOutCubic"}]}
    />
    <Group id="r67">
      <Morph
        id="shape"
        fill="#e9cdfd"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: 0.1903}, {at: 0.366667, value: 0.7596}, {at: 0.45, value: 1.7037}, {at: 0.533333, value: 3.0154}, {at: 0.616667, value: 4.6846}, {at: 0.7, value: 6.6987}, {at: 0.783333, value: 9.0424}, {at: 0.866667, value: 11.7}, {at: 0.95, value: 14.64}, {at: 1.05, value: 18.53}, {at: 1.15, value: 22.77}, {at: 1.25, value: 27.3}, {at: 1.35, value: 32.08}, {at: 1.466667, value: 37.9}, {at: 1.583333, value: 43.91}, {at: 1.883333, value: 59.54}, {at: 1.983333, value: 64.62}, {at: 2.066667, value: 68.73}, {at: 2.166667, value: 73.47}, {at: 2.266667, value: 77.96}, {at: 2.35, value: 81.47}, {at: 2.433333, value: 84.73}, {at: 2.483333, value: 86.57}, {at: 2.533333, value: 88.3}, {at: 2.583333, value: 89.93}, {at: 2.633333, value: 91.45}, {at: 2.683333, value: 92.86}, {at: 2.733333, value: 94.15}, {at: 2.783333, value: 95.32}, {at: 2.833333, value: 96.36}, {at: 2.883333, value: 97.28}, {at: 2.933333, value: 98.06}, {at: 3.016667, value: 99.08}, {at: 3.066667, value: 99.51}, {at: 3.116667, value: 99.81}, {at: 3.2, value: 100}, {at: 3.383333, value: 100}]}
        scale={2.48}
        x={134}
        y={[{at: 0.2, value: 2647}, {at: 2.8, value: -1013, ease: 'inOutCubic'}]}
      >
        <SoftBurst id="from" />
        <Sunny id="to" />
      </Morph>
    </Group>
    <Rect
      id="r68"
      fill="{md.sys.color.secondary-container}"
      h={301}
      radius={9999}
      w={301}
      x={329}
      y={[{at: 0.266667, value: 2698}, {at: 2.866667, value: -962, ease: "inOutCubic"}]}
    />
    <Group id="r69">
      <Morph
        id="shape"
        fill="#e9cdfd"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: -0.0799}, {at: 0.366667, value: -0.319}, {at: 0.45, value: -0.7156}, {at: 0.533333, value: -1.2665}, {at: 0.616667, value: -1.9675}, {at: 0.7, value: -2.8135}, {at: 0.783333, value: -3.7978}, {at: 0.866667, value: -4.9131}, {at: 0.95, value: -6.1508}, {at: 1.05, value: -7.7843}, {at: 1.15, value: -9.5626}, {at: 1.25, value: -11.47}, {at: 1.466667, value: -15.92}, {at: 1.883333, value: -25.01}, {at: 2.066667, value: -28.87}, {at: 2.166667, value: -30.86}, {at: 2.266667, value: -32.74}, {at: 2.35, value: -34.22}, {at: 2.433333, value: -35.59}, {at: 2.533333, value: -37.09}, {at: 2.633333, value: -38.41}, {at: 2.733333, value: -39.54}, {at: 2.833333, value: -40.47}, {at: 2.933333, value: -41.19}, {at: 3.016667, value: -41.61}, {at: 3.116667, value: -41.92}, {at: 3.2, value: -42}, {at: 3.383333, value: -42}]}
        scale={3.24}
        x={514}
        y={[{at: 0.183333, value: 2689}, {at: 2.783333, value: -971, ease: 'inOutCubic'}]}
      >
        <Cookie9 id="from" />
        <Cookie12 id="to" />
      </Morph>
    </Group>
    <Rect
      id="r70"
      fill="{md.sys.color.tertiary-container}"
      h={260}
      radius={78}
      rotate={[{at: 0.2, value: 29}, {at: 2.8, value: 77, ease: "inOutSine"}]}
      w={260}
      x={796}
      y={[{at: 0.266667, value: 2686}, {at: 2.866667, value: -974, ease: "inOutCubic"}]}
    />
    <Group id="r71">
      <Morph
        id="shape"
        fill="#e9cdfd"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.233333, value: -0.0344}, {at: 0.283333, value: -0.215}, {at: 0.333333, value: -0.5499}, {at: 0.383333, value: -1.0381}, {at: 0.416667, value: -1.4481}, {at: 0.466667, value: -2.1887}, {at: 0.516667, value: -3.0782}, {at: 0.566667, value: -4.1141}, {at: 0.616667, value: -5.2936}, {at: 0.666667, value: -6.6135}, {at: 0.716667, value: -8.07}, {at: 0.766667, value: -9.6594}, {at: 0.816667, value: -11.38}, {at: 0.866667, value: -13.22}, {at: 0.916667, value: -15.18}, {at: 0.966667, value: -17.25}, {at: 1.05, value: -20.94}, {at: 1.133333, value: -24.91}, {at: 1.233333, value: -29.97}, {at: 1.333333, value: -35.33}, {at: 1.416667, value: -39.98}, {at: 1.516667, value: -45.72}, {at: 1.816667, value: -63.39}, {at: 1.933333, value: -70.17}, {at: 2.05, value: -76.75}, {at: 2.15, value: -82.15}, {at: 2.25, value: -87.27}, {at: 2.35, value: -92.06}, {at: 2.4, value: -94.31}, {at: 2.45, value: -96.45}, {at: 2.533333, value: -99.78}, {at: 2.616667, value: -102.78}, {at: 2.7, value: -105.43}, {at: 2.783333, value: -107.71}, {at: 2.866667, value: -109.59}, {at: 2.95, value: -111.07}, {at: 3, value: -111.77}, {at: 3.033333, value: -112.14}, {at: 3.083333, value: -112.58}, {at: 3.116667, value: -112.79}, {at: 3.166667, value: -112.97}, {at: 3.2, value: -113}, {at: 3.383333, value: -113}]}
        scale={2.38}
        x={996}
        y={[{at: 0.166667, value: 2658}, {at: 2.766667, value: -1002, ease: 'inOutCubic'}]}
      >
        <SoftBurst id="from" />
        <Sunny id="to" />
      </Morph>
    </Group>
    <Group id="r72">
      <Morph
        id="shape"
        fill="#b0bff4"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: -0.1884}, {at: 0.333333, value: -0.4817}, {at: 0.383333, value: -0.9095}, {at: 0.466667, value: -1.9175}, {at: 0.516667, value: -2.6968}, {at: 0.566667, value: -3.6044}, {at: 0.616667, value: -4.6378}, {at: 0.666667, value: -5.7941}, {at: 0.716667, value: -7.0702}, {at: 0.766667, value: -8.4626}, {at: 0.816667, value: -9.9675}, {at: 0.866667, value: -11.58}, {at: 0.966667, value: -15.11}, {at: 1.05, value: -18.35}, {at: 1.133333, value: -21.82}, {at: 1.233333, value: -26.26}, {at: 1.333333, value: -30.96}, {at: 1.416667, value: -35.03}, {at: 1.516667, value: -40.05}, {at: 1.816667, value: -55.53}, {at: 1.933333, value: -61.48}, {at: 2.05, value: -67.24}, {at: 2.15, value: -71.97}, {at: 2.25, value: -76.46}, {at: 2.35, value: -80.65}, {at: 2.45, value: -84.5}, {at: 2.533333, value: -87.42}, {at: 2.616667, value: -90.05}, {at: 2.7, value: -92.37}, {at: 2.783333, value: -94.36}, {at: 2.866667, value: -96.01}, {at: 2.95, value: -97.31}, {at: 3.033333, value: -98.25}, {at: 3.116667, value: -98.81}, {at: 3.2, value: -99}, {at: 3.383333, value: -99}]}
        scale={3.23}
        x={1139}
        y={[{at: 0.25, value: 2638}, {at: 2.85, value: -1022, ease: 'inOutCubic'}]}
      >
        <Cookie9 id="from" />
        <Cookie12 id="to" />
      </Morph>
    </Group>
    <Group id="r73">
      <Morph
        id="shape"
        fill="#4e5e8c"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: -0.118}, {at: 0.383333, value: -0.5696}, {at: 0.466667, value: -1.2009}, {at: 0.566667, value: -2.2573}, {at: 0.666667, value: -3.6286}, {at: 0.766667, value: -5.2998}, {at: 0.866667, value: -7.2526}, {at: 0.966667, value: -9.4656}, {at: 1.05, value: -11.49}, {at: 1.133333, value: -13.67}, {at: 1.233333, value: -16.45}, {at: 1.333333, value: -19.39}, {at: 1.516667, value: -25.08}, {at: 1.933333, value: -38.5}, {at: 2.05, value: -42.11}, {at: 2.15, value: -45.07}, {at: 2.25, value: -47.88}, {at: 2.35, value: -50.51}, {at: 2.45, value: -52.92}, {at: 2.533333, value: -54.75}, {at: 2.616667, value: -56.39}, {at: 2.7, value: -57.85}, {at: 2.783333, value: -59.1}, {at: 2.866667, value: -60.13}, {at: 2.95, value: -60.94}, {at: 3.033333, value: -61.53}, {at: 3.116667, value: -61.88}, {at: 3.2, value: -62}, {at: 3.383333, value: -62}]}
        scale={3.49}
        x={1356}
        y={[{at: 0.166667, value: 2664}, {at: 2.766667, value: -996, ease: 'inOutCubic'}]}
      >
        <Cookie9 id="from" />
        <Cookie12 id="to" />
      </Morph>
    </Group>
    <Group id="r74">
      <Morph
        id="shape"
        fill="#dde1f9"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: 0.0761}, {at: 0.383333, value: 0.3675}, {at: 0.466667, value: 0.7748}, {at: 0.566667, value: 1.4563}, {at: 0.666667, value: 2.341}, {at: 0.766667, value: 3.4192}, {at: 0.866667, value: 4.6791}, {at: 0.966667, value: 6.1068}, {at: 1.133333, value: 8.8161}, {at: 1.233333, value: 10.61}, {at: 1.333333, value: 12.51}, {at: 1.516667, value: 16.18}, {at: 1.933333, value: 24.84}, {at: 2.15, value: 29.08}, {at: 2.25, value: 30.89}, {at: 2.35, value: 32.59}, {at: 2.45, value: 34.14}, {at: 2.533333, value: 35.32}, {at: 2.616667, value: 36.38}, {at: 2.7, value: 37.32}, {at: 2.783333, value: 38.13}, {at: 2.866667, value: 38.79}, {at: 2.95, value: 39.32}, {at: 3.033333, value: 39.7}, {at: 3.116667, value: 39.92}, {at: 3.2, value: 40}, {at: 3.383333, value: 40}]}
        scale={3.4}
        x={1596}
        y={[{at: 0.25, value: 2654}, {at: 2.85, value: -1006, ease: 'inOutCubic'}]}
      >
        <Cookie9 id="from" />
        <Cookie12 id="to" />
      </Morph>
    </Group>
    <Rect
      id="r75"
      fill="{md.sys.color.tertiary}"
      h={335}
      radius={100}
      rotate={[{at: 0.2, value: 33}, {at: 2.8, value: -110, ease: "inOutSine"}]}
      w={335}
      x={1769}
      y={[{at: 0.166667, value: 2635}, {at: 2.766667, value: -1025, ease: "inOutCubic"}]}
    />
    <Group id="r76">
      <Morph
        id="shape"
        fill="#4e5e8c"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: 0.097}, {at: 0.366667, value: 0.3874}, {at: 0.45, value: 0.8689}, {at: 0.533333, value: 1.5378}, {at: 0.616667, value: 2.3892}, {at: 0.7, value: 3.4164}, {at: 0.783333, value: 4.6116}, {at: 0.866667, value: 5.9659}, {at: 0.95, value: 7.4688}, {at: 1.05, value: 9.4523}, {at: 1.15, value: 11.61}, {at: 1.25, value: 13.92}, {at: 1.35, value: 16.36}, {at: 1.466667, value: 19.33}, {at: 1.883333, value: 30.37}, {at: 2.066667, value: 35.05}, {at: 2.166667, value: 37.47}, {at: 2.266667, value: 39.76}, {at: 2.35, value: 41.55}, {at: 2.433333, value: 43.21}, {at: 2.533333, value: 45.03}, {at: 2.633333, value: 46.64}, {at: 2.733333, value: 48.02}, {at: 2.833333, value: 49.14}, {at: 2.933333, value: 50.01}, {at: 3.016667, value: 50.53}, {at: 3.116667, value: 50.9}, {at: 3.2, value: 51}, {at: 3.383333, value: 51}]}
        scale={2.48}
        x={1982}
        y={[{at: 0.166667, value: 2672}, {at: 2.766667, value: -988, ease: 'inOutCubic'}]}
      >
        <Cookie9 id="from" />
        <Cookie12 id="to" />
      </Morph>
    </Group>
    <Group id="r77">
      <Morph
        id="shape"
        fill="#b0bff4"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: -0.0875}, {at: 0.383333, value: -0.4226}, {at: 0.466667, value: -0.891}, {at: 0.566667, value: -1.6748}, {at: 0.666667, value: -2.6922}, {at: 0.766667, value: -3.9321}, {at: 0.866667, value: -5.381}, {at: 0.966667, value: -7.0229}, {at: 1.05, value: -8.5256}, {at: 1.133333, value: -10.14}, {at: 1.233333, value: -12.2}, {at: 1.333333, value: -14.38}, {at: 1.516667, value: -18.61}, {at: 1.933333, value: -28.56}, {at: 2.05, value: -31.24}, {at: 2.15, value: -33.44}, {at: 2.25, value: -35.53}, {at: 2.35, value: -37.47}, {at: 2.45, value: -39.26}, {at: 2.533333, value: -40.62}, {at: 2.616667, value: -41.84}, {at: 2.7, value: -42.92}, {at: 2.783333, value: -43.85}, {at: 2.866667, value: -44.61}, {at: 2.95, value: -45.22}, {at: 3.033333, value: -45.65}, {at: 3.116667, value: -45.91}, {at: 3.2, value: -46}, {at: 3.383333, value: -46}]}
        scale={2.42}
        x={70}
        y={[{at: 0.216667, value: 2832}, {at: 2.816667, value: -828, ease: 'inOutCubic'}]}
      >
        <SoftBurst id="from" />
        <Sunny id="to" />
      </Morph>
    </Group>
    <Rect
      id="r78"
      fill="{md.sys.color.secondary-container}"
      h={243}
      radius={72}
      rotate={[{at: 0.2, value: 44}, {at: 2.8, value: -62, ease: "inOutSine"}]}
      w={243}
      x={242}
      y={[{at: 0.266667, value: 2878}, {at: 2.866667, value: -782, ease: "inOutCubic"}]}
    />
    <Rect
      id="r79"
      fill="{md.sys.color.tertiary-container}"
      h={179}
      radius={9999}
      rotate={[{at: 0.2, value: -25}, {at: 2.8, value: 17, ease: "inOutSine"}]}
      w={433}
      x={475}
      y={[{at: 0.15, value: 2877}, {at: 2.75, value: -783, ease: "inOutCubic"}]}
    />
    <Group id="r80">
      <Morph
        id="shape"
        fill="#dde1f9"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: 0.2074}, {at: 0.366667, value: 0.828}, {at: 0.45, value: 1.857}, {at: 0.533333, value: 3.2868}, {at: 0.616667, value: 5.1062}, {at: 0.7, value: 7.3016}, {at: 0.783333, value: 9.8562}, {at: 0.866667, value: 12.75}, {at: 0.95, value: 15.96}, {at: 1.05, value: 20.2}, {at: 1.15, value: 24.82}, {at: 1.25, value: 29.76}, {at: 1.35, value: 34.97}, {at: 1.466667, value: 41.32}, {at: 1.583333, value: 47.86}, {at: 1.883333, value: 64.9}, {at: 1.983333, value: 70.43}, {at: 2.066667, value: 74.92}, {at: 2.166667, value: 80.09}, {at: 2.266667, value: 84.98}, {at: 2.35, value: 88.8}, {at: 2.433333, value: 92.36}, {at: 2.483333, value: 94.36}, {at: 2.533333, value: 96.25}, {at: 2.583333, value: 98.03}, {at: 2.633333, value: 99.68}, {at: 2.683333, value: 101.22}, {at: 2.733333, value: 102.62}, {at: 2.783333, value: 103.89}, {at: 2.833333, value: 105.03}, {at: 2.883333, value: 106.03}, {at: 2.933333, value: 106.89}, {at: 3.016667, value: 108}, {at: 3.066667, value: 108.47}, {at: 3.116667, value: 108.79}, {at: 3.2, value: 109}, {at: 3.383333, value: 109}]}
        scale={2.84}
        x={679}
        y={[{at: 0.233333, value: 2846}, {at: 2.833333, value: -814, ease: 'inOutCubic'}]}
      >
        <Cookie9 id="from" />
        <Cookie12 id="to" />
      </Morph>
    </Group>
    <Rect
      id="r81"
      fill="{md.sys.color.primary-container}"
      h={326}
      radius={97}
      rotate={[{at: 0.2, value: 19}, {at: 2.8, value: -41, ease: "inOutSine"}]}
      w={326}
      x={855}
      y={[{at: 0.216667, value: 2888}, {at: 2.816667, value: -772, ease: "inOutCubic"}]}
    />
    <Rect
      id="r82"
      fill="{md.sys.color.tertiary-container}"
      h={160}
      radius={9999}
      rotate={[{at: 0.2, value: 19}, {at: 2.8, value: 17, ease: "inOutSine"}]}
      w={388}
      x={1098}
      y={[{at: 0.15, value: 2883}, {at: 2.75, value: -777, ease: "inOutCubic"}]}
    />
    <Rect
      id="r83"
      fill="{md.sys.color.tertiary-container}"
      h={263}
      radius={78}
      rotate={[{at: 0.2, value: 15}, {at: 2.8, value: -100, ease: "inOutSine"}]}
      w={263}
      x={1308}
      y={[{at: 0.15, value: 2859}, {at: 2.75, value: -801, ease: "inOutCubic"}]}
    />
    <Rect
      id="r84"
      fill="{md.sys.color.primary-container}"
      h={292}
      radius={87}
      rotate={[{at: 0.2, value: 3}, {at: 2.8, value: 71, ease: "inOutSine"}]}
      w={292}
      x={1499}
      y={[{at: 0.183333, value: 2836}, {at: 2.783333, value: -824, ease: "inOutCubic"}]}
    />
    <Rect
      id="r85"
      fill="{md.sys.color.tertiary-container}"
      h={255}
      radius={9999}
      w={255}
      x={1700}
      y={[{at: 0.15, value: 2851}, {at: 2.75, value: -809, ease: "inOutCubic"}]}
    />
    <Group id="r86">
      <Morph
        id="shape"
        fill="#dde1f9"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: 0.1104}, {at: 0.366667, value: 0.4406}, {at: 0.45, value: 0.9882}, {at: 0.533333, value: 1.7489}, {at: 0.616667, value: 2.7171}, {at: 0.7, value: 3.8853}, {at: 0.783333, value: 5.2446}, {at: 0.866667, value: 6.7847}, {at: 0.95, value: 8.4939}, {at: 1.05, value: 10.75}, {at: 1.15, value: 13.21}, {at: 1.25, value: 15.83}, {at: 1.35, value: 18.61}, {at: 1.466667, value: 21.98}, {at: 1.883333, value: 34.53}, {at: 2.066667, value: 39.86}, {at: 2.166667, value: 42.61}, {at: 2.266667, value: 45.22}, {at: 2.35, value: 47.25}, {at: 2.433333, value: 49.15}, {at: 2.533333, value: 51.22}, {at: 2.633333, value: 53.04}, {at: 2.733333, value: 54.61}, {at: 2.833333, value: 55.89}, {at: 2.933333, value: 56.88}, {at: 3.016667, value: 57.47}, {at: 3.116667, value: 57.89}, {at: 3.2, value: 58}, {at: 3.383333, value: 58}]}
        scale={2.63}
        x={1906}
        y={[{at: 0.216667, value: 2897}, {at: 2.816667, value: -763, ease: 'inOutCubic'}]}
      >
        <Cookie9 id="from" />
        <Cookie12 id="to" />
      </Morph>
    </Group>
    <Group id="r87">
      <Morph
        id="shape"
        fill="#b0bff4"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.233333, value: 0.0338}, {at: 0.283333, value: 0.2112}, {at: 0.316667, value: 0.4137}, {at: 0.366667, value: 0.8432}, {at: 0.45, value: 1.8911}, {at: 0.533333, value: 3.3471}, {at: 0.616667, value: 5.1999}, {at: 0.7, value: 7.4356}, {at: 0.783333, value: 10.04}, {at: 0.866667, value: 12.98}, {at: 0.95, value: 16.26}, {at: 1, value: 18.36}, {at: 1.05, value: 20.57}, {at: 1.15, value: 25.27}, {at: 1.25, value: 30.3}, {at: 1.35, value: 35.61}, {at: 1.466667, value: 42.07}, {at: 1.583333, value: 48.74}, {at: 1.883333, value: 66.09}, {at: 1.983333, value: 71.73}, {at: 2.066667, value: 76.29}, {at: 2.166667, value: 81.56}, {at: 2.266667, value: 86.54}, {at: 2.35, value: 90.43}, {at: 2.433333, value: 94.05}, {at: 2.483333, value: 96.09}, {at: 2.533333, value: 98.02}, {at: 2.583333, value: 99.82}, {at: 2.633333, value: 101.51}, {at: 2.683333, value: 103.07}, {at: 2.733333, value: 104.5}, {at: 2.783333, value: 105.8}, {at: 2.833333, value: 106.96}, {at: 2.883333, value: 107.98}, {at: 2.933333, value: 108.85}, {at: 3.016667, value: 109.98}, {at: 3.066667, value: 110.46}, {at: 3.116667, value: 110.79}, {at: 3.166667, value: 110.97}, {at: 3.2, value: 111}, {at: 3.383333, value: 111}]}
        scale={3.39}
        x={2098}
        y={[{at: 0.166667, value: 2828}, {at: 2.766667, value: -832, ease: 'inOutCubic'}]}
      >
        <SoftBurst id="from" />
        <Sunny id="to" />
      </Morph>
    </Group>
    <Group id="r88">
      <Morph
        id="shape"
        fill="#dde1f9"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: 0.1541}, {at: 0.333333, value: 0.3941}, {at: 0.383333, value: 0.7441}, {at: 0.466667, value: 1.5689}, {at: 0.516667, value: 2.2065}, {at: 0.566667, value: 2.9491}, {at: 0.616667, value: 3.7945}, {at: 0.666667, value: 4.7406}, {at: 0.766667, value: 6.924}, {at: 0.866667, value: 9.4752}, {at: 0.966667, value: 12.37}, {at: 1.05, value: 15.01}, {at: 1.133333, value: 17.85}, {at: 1.233333, value: 21.49}, {at: 1.333333, value: 25.33}, {at: 1.416667, value: 28.66}, {at: 1.516667, value: 32.77}, {at: 1.933333, value: 50.3}, {at: 2.05, value: 55.01}, {at: 2.15, value: 58.89}, {at: 2.25, value: 62.56}, {at: 2.35, value: 65.99}, {at: 2.45, value: 69.14}, {at: 2.533333, value: 71.52}, {at: 2.616667, value: 73.68}, {at: 2.7, value: 75.57}, {at: 2.783333, value: 77.21}, {at: 2.866667, value: 78.56}, {at: 2.95, value: 79.62}, {at: 3.033333, value: 80.38}, {at: 3.116667, value: 80.85}, {at: 3.2, value: 81}, {at: 3.383333, value: 81}]}
        scale={2.73}
        x={-74}
        y={[{at: 0.15, value: 3065}, {at: 2.75, value: -595, ease: 'inOutCubic'}]}
      >
        <Cookie9 id="from" />
        <Cookie12 id="to" />
      </Morph>
    </Group>
    <Group id="r89">
      <Morph
        id="shape"
        fill="#e9cdfd"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: -0.1065}, {at: 0.366667, value: -0.4254}, {at: 0.45, value: -0.9541}, {at: 0.533333, value: -1.6886}, {at: 0.616667, value: -2.6234}, {at: 0.7, value: -3.7513}, {at: 0.783333, value: -5.0637}, {at: 0.866667, value: -6.5508}, {at: 0.95, value: -8.201}, {at: 1.05, value: -10.38}, {at: 1.15, value: -12.75}, {at: 1.25, value: -15.29}, {at: 1.35, value: -17.97}, {at: 1.466667, value: -21.23}, {at: 1.883333, value: -33.34}, {at: 2.066667, value: -38.49}, {at: 2.166667, value: -41.15}, {at: 2.266667, value: -43.66}, {at: 2.35, value: -45.62}, {at: 2.433333, value: -47.45}, {at: 2.533333, value: -49.45}, {at: 2.633333, value: -51.21}, {at: 2.733333, value: -52.72}, {at: 2.833333, value: -53.96}, {at: 2.933333, value: -54.92}, {at: 3.016667, value: -55.49}, {at: 3.116667, value: -55.89}, {at: 3.2, value: -56}, {at: 3.383333, value: -56}]}
        scale={2.37}
        x={146}
        y={[{at: 0.133333, value: 3028}, {at: 2.733333, value: -632, ease: 'inOutCubic'}]}
      >
        <Cookie9 id="from" />
        <Cookie12 id="to" />
      </Morph>
    </Group>
    <Rect
      id="r90"
      fill="{md.sys.color.primary-container}"
      h={234}
      radius={9999}
      w={234}
      x={355}
      y={[{at: 0.166667, value: 3079}, {at: 2.766667, value: -581, ease: "inOutCubic"}]}
    />
    <Rect
      id="r91"
      fill="{md.sys.color.tertiary-container}"
      h={233}
      radius={9999}
      w={233}
      x={556}
      y={[{at: 0.15, value: 3049}, {at: 2.75, value: -611, ease: "inOutCubic"}]}
    />
    <Group id="r92">
      <Morph
        id="shape"
        fill="#e9cdfd"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: 0.1788}, {at: 0.333333, value: 0.4574}, {at: 0.383333, value: 0.8635}, {at: 0.466667, value: 1.8207}, {at: 0.516667, value: 2.5606}, {at: 0.566667, value: 3.4224}, {at: 0.616667, value: 4.4035}, {at: 0.666667, value: 5.5015}, {at: 0.716667, value: 6.7131}, {at: 0.766667, value: 8.0352}, {at: 0.816667, value: 9.4641}, {at: 0.866667, value: 11}, {at: 0.966667, value: 14.35}, {at: 1.05, value: 17.42}, {at: 1.133333, value: 20.72}, {at: 1.233333, value: 24.93}, {at: 1.333333, value: 29.39}, {at: 1.416667, value: 33.26}, {at: 1.516667, value: 38.03}, {at: 1.816667, value: 52.73}, {at: 1.933333, value: 58.37}, {at: 2.05, value: 63.84}, {at: 2.15, value: 68.34}, {at: 2.25, value: 72.6}, {at: 2.35, value: 76.58}, {at: 2.45, value: 80.23}, {at: 2.533333, value: 83}, {at: 2.616667, value: 85.5}, {at: 2.7, value: 87.7}, {at: 2.783333, value: 89.6}, {at: 2.866667, value: 91.17}, {at: 2.95, value: 92.4}, {at: 3.033333, value: 93.29}, {at: 3.116667, value: 93.82}, {at: 3.2, value: 94}, {at: 3.383333, value: 94}]}
        scale={2.66}
        x={744}
        y={[{at: 0.2, value: 3091}, {at: 2.8, value: -569, ease: 'inOutCubic'}]}
      >
        <Cookie9 id="from" />
        <Cookie12 id="to" />
      </Morph>
    </Group>
    <Rect
      id="r93"
      fill="{md.sys.color.secondary-container}"
      h={288}
      radius={9999}
      w={288}
      x={925}
      y={[{at: 0.2, value: 3066}, {at: 2.8, value: -594, ease: "inOutCubic"}]}
    />
    <Group id="r94">
      <Morph
        id="shape"
        fill="#e9cdfd"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: -0.1008}, {at: 0.383333, value: -0.4869}, {at: 0.466667, value: -1.0266}, {at: 0.566667, value: -1.9296}, {at: 0.666667, value: -3.1019}, {at: 0.766667, value: -4.5305}, {at: 0.866667, value: -6.1998}, {at: 0.966667, value: -8.0916}, {at: 1.05, value: -9.823}, {at: 1.133333, value: -11.68}, {at: 1.233333, value: -14.06}, {at: 1.333333, value: -16.57}, {at: 1.516667, value: -21.44}, {at: 1.933333, value: -32.91}, {at: 2.05, value: -36}, {at: 2.15, value: -38.53}, {at: 2.25, value: -40.93}, {at: 2.35, value: -43.18}, {at: 2.45, value: -45.24}, {at: 2.533333, value: -46.8}, {at: 2.616667, value: -48.21}, {at: 2.7, value: -49.45}, {at: 2.783333, value: -50.52}, {at: 2.866667, value: -51.4}, {at: 2.95, value: -52.1}, {at: 3.033333, value: -52.6}, {at: 3.116667, value: -52.9}, {at: 3.2, value: -53}, {at: 3.383333, value: -53}]}
        scale={3.51}
        x={1166}
        y={[{at: 0.283333, value: 3030}, {at: 2.883333, value: -630, ease: 'inOutCubic'}]}
      >
        <SoftBurst id="from" />
        <Sunny id="to" />
      </Morph>
    </Group>
    <Group id="r95">
      <Morph
        id="shape"
        fill="#b0bff4"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.233333, value: -0.0344}, {at: 0.283333, value: -0.215}, {at: 0.333333, value: -0.5499}, {at: 0.383333, value: -1.0381}, {at: 0.416667, value: -1.4481}, {at: 0.466667, value: -2.1887}, {at: 0.516667, value: -3.0782}, {at: 0.566667, value: -4.1141}, {at: 0.616667, value: -5.2936}, {at: 0.666667, value: -6.6135}, {at: 0.716667, value: -8.07}, {at: 0.766667, value: -9.6594}, {at: 0.816667, value: -11.38}, {at: 0.866667, value: -13.22}, {at: 0.916667, value: -15.18}, {at: 0.966667, value: -17.25}, {at: 1.05, value: -20.94}, {at: 1.133333, value: -24.91}, {at: 1.233333, value: -29.97}, {at: 1.333333, value: -35.33}, {at: 1.416667, value: -39.98}, {at: 1.516667, value: -45.72}, {at: 1.816667, value: -63.39}, {at: 1.933333, value: -70.17}, {at: 2.05, value: -76.75}, {at: 2.15, value: -82.15}, {at: 2.25, value: -87.27}, {at: 2.35, value: -92.06}, {at: 2.4, value: -94.31}, {at: 2.45, value: -96.45}, {at: 2.533333, value: -99.78}, {at: 2.616667, value: -102.78}, {at: 2.7, value: -105.43}, {at: 2.783333, value: -107.71}, {at: 2.866667, value: -109.59}, {at: 2.95, value: -111.07}, {at: 3, value: -111.77}, {at: 3.033333, value: -112.14}, {at: 3.083333, value: -112.58}, {at: 3.116667, value: -112.79}, {at: 3.166667, value: -112.97}, {at: 3.2, value: -113}, {at: 3.383333, value: -113}]}
        scale={2.83}
        x={1326}
        y={[{at: 0.283333, value: 3077}, {at: 2.883333, value: -583, ease: 'inOutCubic'}]}
      >
        <SoftBurst id="from" />
        <Sunny id="to" />
      </Morph>
    </Group>
    <Group id="r96">
      <Morph
        id="shape"
        fill="#e9cdfd"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: -0.1427}, {at: 0.366667, value: -0.5697}, {at: 0.45, value: -1.2778}, {at: 0.533333, value: -2.2615}, {at: 0.616667, value: -3.5135}, {at: 0.7, value: -5.024}, {at: 0.783333, value: -6.7818}, {at: 0.866667, value: -8.7733}, {at: 0.95, value: -10.98}, {at: 1.05, value: -13.9}, {at: 1.15, value: -17.08}, {at: 1.25, value: -20.48}, {at: 1.35, value: -24.06}, {at: 1.466667, value: -28.43}, {at: 1.883333, value: -44.66}, {at: 2.066667, value: -51.55}, {at: 2.166667, value: -55.11}, {at: 2.266667, value: -58.47}, {at: 2.35, value: -61.1}, {at: 2.433333, value: -63.55}, {at: 2.533333, value: -66.23}, {at: 2.633333, value: -68.59}, {at: 2.733333, value: -70.61}, {at: 2.833333, value: -72.27}, {at: 2.933333, value: -73.55}, {at: 3.016667, value: -74.31}, {at: 3.066667, value: -74.64}, {at: 3.116667, value: -74.86}, {at: 3.2, value: -75}, {at: 3.383333, value: -75}]}
        scale={3.3}
        x={1540}
        y={[{at: 0.2, value: 3085}, {at: 2.8, value: -575, ease: 'inOutCubic'}]}
      >
        <SoftBurst id="from" />
        <Sunny id="to" />
      </Morph>
    </Group>
    <Group id="r97">
      <Morph
        id="shape"
        fill="#e9cdfd"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: -0.1636}, {at: 0.333333, value: -0.4185}, {at: 0.383333, value: -0.79}, {at: 0.466667, value: -1.6657}, {at: 0.516667, value: -2.3427}, {at: 0.566667, value: -3.1311}, {at: 0.616667, value: -4.0288}, {at: 0.666667, value: -5.0333}, {at: 0.716667, value: -6.1418}, {at: 0.766667, value: -7.3514}, {at: 0.866667, value: -10.06}, {at: 0.966667, value: -13.13}, {at: 1.05, value: -15.94}, {at: 1.133333, value: -18.95}, {at: 1.233333, value: -22.81}, {at: 1.333333, value: -26.89}, {at: 1.416667, value: -30.43}, {at: 1.516667, value: -34.8}, {at: 1.933333, value: -53.4}, {at: 2.05, value: -58.41}, {at: 2.15, value: -62.52}, {at: 2.25, value: -66.42}, {at: 2.35, value: -70.06}, {at: 2.45, value: -73.41}, {at: 2.533333, value: -75.94}, {at: 2.616667, value: -78.22}, {at: 2.7, value: -80.24}, {at: 2.783333, value: -81.97}, {at: 2.866667, value: -83.41}, {at: 2.95, value: -84.53}, {at: 3.033333, value: -85.35}, {at: 3.116667, value: -85.84}, {at: 3.2, value: -86}, {at: 3.383333, value: -86}]}
        scale={3.21}
        x={1735}
        y={[{at: 0.25, value: 3062}, {at: 2.85, value: -598, ease: 'inOutCubic'}]}
      >
        <Cookie9 id="from" />
        <Cookie12 id="to" />
      </Morph>
    </Group>
    <Group id="r98">
      <Morph
        id="shape"
        fill="#b0bff4"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: -0.1104}, {at: 0.366667, value: -0.4406}, {at: 0.45, value: -0.9882}, {at: 0.533333, value: -1.7489}, {at: 0.616667, value: -2.7171}, {at: 0.7, value: -3.8853}, {at: 0.783333, value: -5.2446}, {at: 0.866667, value: -6.7847}, {at: 0.95, value: -8.4939}, {at: 1.05, value: -10.75}, {at: 1.15, value: -13.21}, {at: 1.25, value: -15.83}, {at: 1.35, value: -18.61}, {at: 1.466667, value: -21.98}, {at: 1.883333, value: -34.53}, {at: 2.066667, value: -39.86}, {at: 2.166667, value: -42.61}, {at: 2.266667, value: -45.22}, {at: 2.35, value: -47.25}, {at: 2.433333, value: -49.15}, {at: 2.533333, value: -51.22}, {at: 2.633333, value: -53.04}, {at: 2.733333, value: -54.61}, {at: 2.833333, value: -55.89}, {at: 2.933333, value: -56.88}, {at: 3.016667, value: -57.47}, {at: 3.116667, value: -57.89}, {at: 3.2, value: -58}, {at: 3.383333, value: -58}]}
        scale={3.56}
        x={1955}
        y={[{at: 0.2, value: 3055}, {at: 2.8, value: -605, ease: 'inOutCubic'}]}
      >
        <SoftBurst id="from" />
        <Sunny id="to" />
      </Morph>
    </Group>
    <Rect
      id="r99"
      fill="{md.sys.color.primary-container}"
      h={254}
      radius={76}
      rotate={[{at: 0.2, value: 12}, {at: 2.8, value: -76, ease: "inOutSine"}]}
      w={254}
      x={40}
      y={[{at: 0.15, value: 3284}, {at: 2.75, value: -376, ease: "inOutCubic"}]}
    />
    <Rect
      id="r100"
      fill="{md.sys.color.secondary-container}"
      h={350}
      radius={105}
      rotate={[{at: 0.2, value: 24}, {at: 2.8, value: -65, ease: "inOutSine"}]}
      w={350}
      x={306}
      y={[{at: 0.266667, value: 3263}, {at: 2.866667, value: -397, ease: "inOutCubic"}]}
    />
    <Group id="r101">
      <Morph
        id="shape"
        fill="#e9cdfd"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: -0.1522}, {at: 0.333333, value: -0.3893}, {at: 0.383333, value: -0.7349}, {at: 0.466667, value: -1.5495}, {at: 0.516667, value: -2.1793}, {at: 0.566667, value: -2.9126}, {at: 0.666667, value: -4.6821}, {at: 0.766667, value: -6.8385}, {at: 0.866667, value: -9.3582}, {at: 0.966667, value: -12.21}, {at: 1.05, value: -14.83}, {at: 1.133333, value: -17.63}, {at: 1.233333, value: -21.22}, {at: 1.333333, value: -25.02}, {at: 1.416667, value: -28.31}, {at: 1.516667, value: -32.37}, {at: 1.933333, value: -49.68}, {at: 2.05, value: -54.33}, {at: 2.15, value: -58.16}, {at: 2.25, value: -61.79}, {at: 2.35, value: -65.17}, {at: 2.45, value: -68.28}, {at: 2.533333, value: -70.64}, {at: 2.616667, value: -72.77}, {at: 2.7, value: -74.64}, {at: 2.783333, value: -76.25}, {at: 2.866667, value: -77.59}, {at: 2.95, value: -78.64}, {at: 3.033333, value: -79.39}, {at: 3.116667, value: -79.85}, {at: 3.2, value: -80}, {at: 3.383333, value: -80}]}
        scale={2.77}
        x={498}
        y={[{at: 0.25, value: 3223}, {at: 2.85, value: -437, ease: 'inOutCubic'}]}
      >
        <Cookie9 id="from" />
        <Cookie12 id="to" />
      </Morph>
    </Group>
    <Group id="r102">
      <Morph
        id="shape"
        fill="#dde1f9"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: 0.1846}, {at: 0.333333, value: 0.472}, {at: 0.383333, value: 0.8911}, {at: 0.466667, value: 1.8788}, {at: 0.516667, value: 2.6423}, {at: 0.566667, value: 3.5316}, {at: 0.616667, value: 4.5441}, {at: 0.666667, value: 5.677}, {at: 0.716667, value: 6.9274}, {at: 0.766667, value: 8.2917}, {at: 0.816667, value: 9.7662}, {at: 0.866667, value: 11.35}, {at: 0.966667, value: 14.81}, {at: 1.05, value: 17.98}, {at: 1.133333, value: 21.38}, {at: 1.233333, value: 25.73}, {at: 1.333333, value: 30.33}, {at: 1.416667, value: 34.32}, {at: 1.516667, value: 39.25}, {at: 1.816667, value: 54.41}, {at: 1.933333, value: 60.23}, {at: 2.05, value: 65.88}, {at: 2.15, value: 70.52}, {at: 2.25, value: 74.91}, {at: 2.35, value: 79.02}, {at: 2.45, value: 82.79}, {at: 2.533333, value: 85.65}, {at: 2.616667, value: 88.23}, {at: 2.7, value: 90.5}, {at: 2.783333, value: 92.46}, {at: 2.866667, value: 94.08}, {at: 2.95, value: 95.35}, {at: 3.033333, value: 96.26}, {at: 3.116667, value: 96.82}, {at: 3.2, value: 97}, {at: 3.383333, value: 97}]}
        scale={3.28}
        x={696}
        y={[{at: 0.2, value: 3225}, {at: 2.8, value: -435, ease: 'inOutCubic'}]}
      >
        <Cookie9 id="from" />
        <Cookie12 id="to" />
      </Morph>
    </Group>
    <Group id="r103">
      <Morph
        id="shape"
        fill="#e9cdfd"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: 0.1636}, {at: 0.333333, value: 0.4185}, {at: 0.383333, value: 0.79}, {at: 0.466667, value: 1.6657}, {at: 0.516667, value: 2.3427}, {at: 0.566667, value: 3.1311}, {at: 0.616667, value: 4.0288}, {at: 0.666667, value: 5.0333}, {at: 0.716667, value: 6.1418}, {at: 0.766667, value: 7.3514}, {at: 0.866667, value: 10.06}, {at: 0.966667, value: 13.13}, {at: 1.05, value: 15.94}, {at: 1.133333, value: 18.95}, {at: 1.233333, value: 22.81}, {at: 1.333333, value: 26.89}, {at: 1.416667, value: 30.43}, {at: 1.516667, value: 34.8}, {at: 1.933333, value: 53.4}, {at: 2.05, value: 58.41}, {at: 2.15, value: 62.52}, {at: 2.25, value: 66.42}, {at: 2.35, value: 70.06}, {at: 2.45, value: 73.41}, {at: 2.533333, value: 75.94}, {at: 2.616667, value: 78.22}, {at: 2.7, value: 80.24}, {at: 2.783333, value: 81.97}, {at: 2.866667, value: 83.41}, {at: 2.95, value: 84.53}, {at: 3.033333, value: 85.35}, {at: 3.116667, value: 85.84}, {at: 3.2, value: 86}, {at: 3.383333, value: 86}]}
        scale={2.45}
        x={910}
        y={[{at: 0.216667, value: 3296}, {at: 2.816667, value: -364, ease: 'inOutCubic'}]}
      >
        <SoftBurst id="from" />
        <Sunny id="to" />
      </Morph>
    </Group>
    <Group id="r104">
      <Morph
        id="shape"
        fill="#6c567f"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: -0.0818}, {at: 0.383333, value: -0.395}, {at: 0.466667, value: -0.8329}, {at: 0.566667, value: -1.5655}, {at: 0.666667, value: -2.5166}, {at: 0.766667, value: -3.6757}, {at: 0.866667, value: -5.03}, {at: 0.966667, value: -6.5648}, {at: 1.05, value: -7.9696}, {at: 1.133333, value: -9.4774}, {at: 1.233333, value: -11.41}, {at: 1.333333, value: -13.45}, {at: 1.516667, value: -17.4}, {at: 1.933333, value: -26.7}, {at: 2.15, value: -31.26}, {at: 2.25, value: -33.21}, {at: 2.35, value: -35.03}, {at: 2.45, value: -36.7}, {at: 2.533333, value: -37.97}, {at: 2.616667, value: -39.11}, {at: 2.7, value: -40.12}, {at: 2.783333, value: -40.99}, {at: 2.866667, value: -41.7}, {at: 2.95, value: -42.27}, {at: 3.033333, value: -42.67}, {at: 3.116667, value: -42.92}, {at: 3.2, value: -43}, {at: 3.383333, value: -43}]}
        scale={2.82}
        x={1085}
        y={[{at: 0.166667, value: 3224}, {at: 2.766667, value: -436, ease: 'inOutCubic'}]}
      >
        <SoftBurst id="from" />
        <Sunny id="to" />
      </Morph>
    </Group>
    <Group id="r105">
      <Morph
        id="shape"
        fill="#b0bff4"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: -0.1427}, {at: 0.366667, value: -0.5697}, {at: 0.45, value: -1.2778}, {at: 0.533333, value: -2.2615}, {at: 0.616667, value: -3.5135}, {at: 0.7, value: -5.024}, {at: 0.783333, value: -6.7818}, {at: 0.866667, value: -8.7733}, {at: 0.95, value: -10.98}, {at: 1.05, value: -13.9}, {at: 1.15, value: -17.08}, {at: 1.25, value: -20.48}, {at: 1.35, value: -24.06}, {at: 1.466667, value: -28.43}, {at: 1.883333, value: -44.66}, {at: 2.066667, value: -51.55}, {at: 2.166667, value: -55.11}, {at: 2.266667, value: -58.47}, {at: 2.35, value: -61.1}, {at: 2.433333, value: -63.55}, {at: 2.533333, value: -66.23}, {at: 2.633333, value: -68.59}, {at: 2.733333, value: -70.61}, {at: 2.833333, value: -72.27}, {at: 2.933333, value: -73.55}, {at: 3.016667, value: -74.31}, {at: 3.066667, value: -74.64}, {at: 3.116667, value: -74.86}, {at: 3.2, value: -75}, {at: 3.383333, value: -75}]}
        scale={3.35}
        x={1221}
        y={[{at: 0.166667, value: 3267}, {at: 2.766667, value: -393, ease: 'inOutCubic'}]}
      >
        <Cookie9 id="from" />
        <Cookie12 id="to" />
      </Morph>
    </Group>
    <Group id="r106">
      <Morph
        id="shape"
        fill="#b0bff4"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: 0.1598}, {at: 0.366667, value: 0.6381}, {at: 0.45, value: 1.4311}, {at: 0.533333, value: 2.5329}, {at: 0.616667, value: 3.9351}, {at: 0.7, value: 5.6269}, {at: 0.783333, value: 7.5956}, {at: 0.866667, value: 9.8261}, {at: 0.95, value: 12.3}, {at: 1.05, value: 15.57}, {at: 1.15, value: 19.13}, {at: 1.25, value: 22.93}, {at: 1.35, value: 26.95}, {at: 1.466667, value: 31.84}, {at: 1.883333, value: 50.01}, {at: 1.983333, value: 54.28}, {at: 2.066667, value: 57.73}, {at: 2.166667, value: 61.72}, {at: 2.266667, value: 65.49}, {at: 2.35, value: 68.43}, {at: 2.433333, value: 71.18}, {at: 2.533333, value: 74.17}, {at: 2.633333, value: 76.82}, {at: 2.733333, value: 79.08}, {at: 2.783333, value: 80.06}, {at: 2.833333, value: 80.94}, {at: 2.883333, value: 81.71}, {at: 2.933333, value: 82.37}, {at: 3.016667, value: 83.23}, {at: 3.066667, value: 83.59}, {at: 3.116667, value: 83.84}, {at: 3.2, value: 84}, {at: 3.383333, value: 84}]}
        scale={2.52}
        x={1501}
        y={[{at: 0.233333, value: 3252}, {at: 2.833333, value: -408, ease: 'inOutCubic'}]}
      >
        <Cookie9 id="from" />
        <Cookie12 id="to" />
      </Morph>
    </Group>
    <Group id="r107">
      <Morph
        id="shape"
        fill="#e9cdfd"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: -0.1046}, {at: 0.383333, value: -0.5053}, {at: 0.466667, value: -1.0653}, {at: 0.566667, value: -2.0024}, {at: 0.666667, value: -3.2189}, {at: 0.766667, value: -4.7015}, {at: 0.866667, value: -6.4338}, {at: 0.966667, value: -8.3969}, {at: 1.05, value: -10.19}, {at: 1.133333, value: -12.12}, {at: 1.233333, value: -14.59}, {at: 1.333333, value: -17.2}, {at: 1.516667, value: -22.25}, {at: 1.933333, value: -34.15}, {at: 2.05, value: -37.36}, {at: 2.15, value: -39.98}, {at: 2.25, value: -42.48}, {at: 2.35, value: -44.81}, {at: 2.45, value: -46.95}, {at: 2.533333, value: -48.57}, {at: 2.616667, value: -50.03}, {at: 2.7, value: -51.32}, {at: 2.783333, value: -52.42}, {at: 2.866667, value: -53.34}, {at: 2.95, value: -54.06}, {at: 3.033333, value: -54.58}, {at: 3.116667, value: -54.9}, {at: 3.2, value: -55}, {at: 3.383333, value: -55}]}
        scale={2.83}
        x={1698}
        y={[{at: 0.2, value: 3299}, {at: 2.8, value: -361, ease: 'inOutCubic'}]}
      >
        <Cookie9 id="from" />
        <Cookie12 id="to" />
      </Morph>
    </Group>
    <Group id="r108">
      <Morph
        id="shape"
        fill="#b0bff4"
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.65, value: 0.0025}, {at: 0.7, value: 0.0101}, {at: 0.75, value: 0.0226}, {at: 0.8, value: 0.04}, {at: 0.85, value: 0.062}, {at: 0.9, value: 0.0885}, {at: 1, value: 0.1536}, {at: 1.083333, value: 0.2187}, {at: 1.183333, value: 0.3071}, {at: 1.283333, value: 0.4033}, {at: 1.5, value: 0.6197}, {at: 1.616667, value: 0.7294}, {at: 1.716667, value: 0.8136}, {at: 1.816667, value: 0.8852}, {at: 1.866667, value: 0.9153}, {at: 1.916667, value: 0.9412}, {at: 2, value: 0.9743}, {at: 2.083333, value: 0.9941}, {at: 2.166667, value: 1}, {at: 3.383333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.283333, value: 0.1674}, {at: 0.333333, value: 0.4282}, {at: 0.383333, value: 0.8084}, {at: 0.466667, value: 1.7045}, {at: 0.516667, value: 2.3972}, {at: 0.566667, value: 3.2039}, {at: 0.616667, value: 4.1225}, {at: 0.666667, value: 5.1503}, {at: 0.716667, value: 6.2846}, {at: 0.766667, value: 7.5223}, {at: 0.866667, value: 10.29}, {at: 0.966667, value: 13.44}, {at: 1.05, value: 16.31}, {at: 1.133333, value: 19.4}, {at: 1.233333, value: 23.34}, {at: 1.333333, value: 27.52}, {at: 1.416667, value: 31.14}, {at: 1.516667, value: 35.6}, {at: 1.933333, value: 54.64}, {at: 2.05, value: 59.77}, {at: 2.15, value: 63.98}, {at: 2.25, value: 67.96}, {at: 2.35, value: 71.69}, {at: 2.45, value: 75.11}, {at: 2.533333, value: 77.71}, {at: 2.616667, value: 80.04}, {at: 2.7, value: 82.11}, {at: 2.783333, value: 83.88}, {at: 2.866667, value: 85.35}, {at: 2.95, value: 86.5}, {at: 3.033333, value: 87.33}, {at: 3.116667, value: 87.83}, {at: 3.2, value: 88}, {at: 3.383333, value: 88}]}
        scale={3.3}
        x={1840}
        y={[{at: 0.283333, value: 3265}, {at: 2.883333, value: -395, ease: 'inOutCubic'}]}
      >
        <Cookie9 id="from" />
        <Cookie12 id="to" />
      </Morph>
    </Group>
    <Rect
      id="r109"
      fill="{md.sys.color.secondary-container}"
      h={193}
      radius={9999}
      rotate={[{at: 0.2, value: 14}, {at: 2.8, value: -37, ease: "inOutSine"}]}
      w={468}
      x={2032}
      y={[{at: 0.183333, value: 3289}, {at: 2.783333, value: -371, ease: "inOutCubic"}]}
    />
  </Composition>
);
