// Converted by engine/convert.ts from examples/sample, composition "el-frame-long". Do not edit; edit the source and convert again.
import SoftBurst from "../../../library/m3e/soft-burst.tsx";
import Cookie9 from "../../../library/m3e/cookie-9.tsx";
import Pentagon from "../../../library/m3e/pentagon.tsx";
import Pill from "../../../library/m3e/pill.tsx";
import Sunny from "../../../library/m3e/sunny.tsx";
import Cookie12 from "../../../library/m3e/cookie-12.tsx";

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
    <Group
      id="loader0"
      opacity={0.75}
      scale={[{at: 0.133333, value: 0}, {at: 0.733333, value: 1, ease: "outBack(1.4)"}]}
      x={150}
      y={[{at: 0, value: 170}, {at: 7, value: 102}]}
    >
      <Morph
        id="shape"
        fill="#b0bff4"
        progress={[{at: 0, value: 0}, {at: 0.033333, value: 0.0049}, {at: 0.05, value: 0.0108}, {at: 0.083333, value: 0.0287}, {at: 0.133333, value: 0.069}, {at: 0.183333, value: 0.122}, {at: 0.233333, value: 0.1847}, {at: 0.283333, value: 0.254}, {at: 0.466667, value: 0.5274}, {at: 0.55, value: 0.6453}, {at: 0.633333, value: 0.7519}, {at: 0.716667, value: 0.8441}, {at: 0.8, value: 0.9208}, {at: 0.883333, value: 0.9818}, {at: 0.966667, value: 1.0278}, {at: 1.05, value: 1.0603}, {at: 1.116667, value: 1.0777}, {at: 1.183333, value: 1.0885}, {at: 1.25, value: 1.0938}, {at: 1.316667, value: 1.0946}, {at: 1.4, value: 1.0906}, {at: 1.5, value: 1.0808}, {at: 1.833333, value: 1.0352}, {at: 1.983333, value: 1.0177}, {at: 2.116667, value: 1.0059}, {at: 2.266667, value: 0.9972}, {at: 2.566667, value: 0.991}, {at: 3.033333, value: 0.9954}, {at: 3.066667, value: 1.0008}, {at: 3.1, value: 1.0151}, {at: 3.133333, value: 1.0372}, {at: 3.166667, value: 1.0661}, {at: 3.2, value: 1.1006}, {at: 3.25, value: 1.1609}, {at: 3.333333, value: 1.2769}, {at: 3.483333, value: 1.5027}, {at: 3.566667, value: 1.6228}, {at: 3.65, value: 1.7322}, {at: 3.733333, value: 1.8276}, {at: 3.816667, value: 1.9076}, {at: 3.9, value: 1.9717}, {at: 3.983333, value: 2.0205}, {at: 4.033333, value: 2.0431}, {at: 4.083333, value: 2.061}, {at: 4.15, value: 2.0783}, {at: 4.216667, value: 2.0891}, {at: 4.283333, value: 2.0943}, {at: 4.366667, value: 2.0946}, {at: 4.533333, value: 2.081}, {at: 5, value: 2.0193}, {at: 5.266667, value: 1.9987}, {at: 5.5, value: 1.9917}, {at: 5.783333, value: 1.9918}, {at: 6.066667, value: 1.9954}, {at: 6.083333, value: 1.9969}, {at: 6.116667, value: 2.0069}, {at: 6.15, value: 2.0253}, {at: 6.2, value: 2.0661}, {at: 6.233333, value: 2.1006}, {at: 6.283333, value: 2.1609}, {at: 6.366667, value: 2.2769}, {at: 6.516667, value: 2.5027}, {at: 6.583333, value: 2.5995}, {at: 6.65, value: 2.69}, {at: 6.716667, value: 2.7722}, {at: 6.783333, value: 2.8449}, {at: 6.85, value: 2.9076}, {at: 6.916667, value: 2.9601}, {at: 6.983333, value: 3.0027}]}
        rotate={[{at: 0, value: 0}, {at: 0.016667, value: 0.3872}, {at: 0.033333, value: 0.9903}, {at: 0.05, value: 1.7956}, {at: 0.066667, value: 2.7901}, {at: 0.083333, value: 3.9608}, {at: 0.1, value: 5.2951}, {at: 0.116667, value: 6.7809}, {at: 0.133333, value: 8.4061}, {at: 0.15, value: 10.16}, {at: 0.166667, value: 12.03}, {at: 0.183333, value: 14}, {at: 0.2, value: 16.08}, {at: 0.233333, value: 20.47}, {at: 0.25, value: 22.76}, {at: 0.283333, value: 27.53}, {at: 0.333333, value: 34.96}, {at: 0.416667, value: 47.64}, {at: 0.466667, value: 55.16}, {at: 0.516667, value: 62.45}, {at: 0.55, value: 67.15}, {at: 0.6, value: 73.87}, {at: 0.633333, value: 78.11}, {at: 0.666667, value: 82.14}, {at: 0.683333, value: 84.08}, {at: 0.716667, value: 87.78}, {at: 0.75, value: 91.27}, {at: 0.766667, value: 92.92}, {at: 0.8, value: 96.06}, {at: 0.833333, value: 98.97}, {at: 0.85, value: 100.34}, {at: 0.883333, value: 102.92}, {at: 0.916667, value: 105.28}, {at: 0.933333, value: 106.38}, {at: 0.966667, value: 108.43}, {at: 1, value: 110.29}, {at: 1.05, value: 112.73}, {at: 1.083333, value: 114.14}, {at: 1.116667, value: 115.4}, {at: 1.15, value: 116.5}, {at: 1.183333, value: 117.47}, {at: 1.216667, value: 118.32}, {at: 1.25, value: 119.05}, {at: 1.316667, value: 120.22}, {at: 1.35, value: 120.68}, {at: 1.4, value: 121.23}, {at: 1.5, value: 122}, {at: 1.583333, value: 122.41}, {at: 1.833333, value: 123.39}, {at: 1.983333, value: 124.28}, {at: 2.116667, value: 125.42}, {at: 2.183333, value: 126.12}, {at: 2.266667, value: 127.11}, {at: 2.4, value: 128.92}, {at: 2.566667, value: 131.5}, {at: 2.75, value: 134.6}, {at: 3.033333, value: 139.59}, {at: 3.05, value: 140}, {at: 3.066667, value: 140.62}, {at: 3.083333, value: 141.44}, {at: 3.1, value: 142.46}, {at: 3.116667, value: 143.65}, {at: 3.133333, value: 145}, {at: 3.15, value: 146.5}, {at: 3.166667, value: 148.15}, {at: 3.183333, value: 149.92}, {at: 3.2, value: 151.8}, {at: 3.216667, value: 153.8}, {at: 3.25, value: 158.06}, {at: 3.283333, value: 162.62}, {at: 3.333333, value: 169.87}, {at: 3.366667, value: 174.88}, {at: 3.483333, value: 192.66}, {at: 3.533333, value: 200.06}, {at: 3.566667, value: 204.84}, {at: 3.616667, value: 211.71}, {at: 3.65, value: 216.06}, {at: 3.683333, value: 220.21}, {at: 3.7, value: 222.2}, {at: 3.733333, value: 226.03}, {at: 3.766667, value: 229.62}, {at: 3.783333, value: 231.34}, {at: 3.816667, value: 234.59}, {at: 3.85, value: 237.62}, {at: 3.866667, value: 239.05}, {at: 3.9, value: 241.73}, {at: 3.933333, value: 244.2}, {at: 3.95, value: 245.36}, {at: 3.983333, value: 247.51}, {at: 4.033333, value: 250.36}, {at: 4.083333, value: 252.8}, {at: 4.116667, value: 254.21}, {at: 4.15, value: 255.45}, {at: 4.183333, value: 256.56}, {at: 4.216667, value: 257.52}, {at: 4.25, value: 258.36}, {at: 4.283333, value: 259.09}, {at: 4.316667, value: 259.72}, {at: 4.366667, value: 260.49}, {at: 4.45, value: 261.42}, {at: 4.533333, value: 262.02}, {at: 4.616667, value: 262.42}, {at: 4.85, value: 263.31}, {at: 5, value: 264.16}, {at: 5.133333, value: 265.25}, {at: 5.266667, value: 266.69}, {at: 5.383333, value: 268.2}, {at: 5.5, value: 269.91}, {at: 5.633333, value: 272.05}, {at: 5.783333, value: 274.6}, {at: 6.066667, value: 279.59}, {at: 6.083333, value: 280}, {at: 6.1, value: 280.62}, {at: 6.116667, value: 281.44}, {at: 6.133333, value: 282.46}, {at: 6.15, value: 283.65}, {at: 6.166667, value: 285}, {at: 6.183333, value: 286.5}, {at: 6.2, value: 288.15}, {at: 6.216667, value: 289.92}, {at: 6.233333, value: 291.8}, {at: 6.25, value: 293.8}, {at: 6.283333, value: 298.06}, {at: 6.316667, value: 302.62}, {at: 6.366667, value: 309.87}, {at: 6.4, value: 314.88}, {at: 6.516667, value: 332.66}, {at: 6.55, value: 337.62}, {at: 6.583333, value: 342.47}, {at: 6.616667, value: 347.18}, {at: 6.65, value: 351.71}, {at: 6.683333, value: 356.06}, {at: 6.716667, value: 360.21}, {at: 6.75, value: 364.14}, {at: 6.783333, value: 367.85}, {at: 6.816667, value: 371.34}, {at: 6.85, value: 374.59}, {at: 6.883333, value: 377.62}, {at: 6.916667, value: 380.42}, {at: 6.95, value: 383}, {at: 6.983333, value: 385.36}]}
        scale={0.6952}
      >
        <SoftBurst id="s0" />
        <Cookie9 id="s1" />
        <Pentagon id="s2" />
        <Pill id="s3" />
        <Sunny id="s4" />
      </Morph>
    </Group>
    <Group
      id="cookie1"
      opacity={[{at: 0.233333, value: 0}, {at: 0.733333, value: 1, ease: "out(2)"}]}
      scale={[{at: 0.233333, value: 0.6}, {at: 0.833333, value: 1, ease: "outBack(1.4)"}]}
      x={1780}
      y={[{at: 0, value: 150}, {at: 7, value: 82}]}
    >
      <Morph
        id="shape"
        fill="#dde1f9"
        progress={[{at: 0, value: 0}, {at: 2.8, value: 0}, {at: 2.816667, value: 0.0245}, {at: 2.833333, value: 0.0862}, {at: 2.85, value: 0.1706}, {at: 2.9, value: 0.464}, {at: 2.916667, value: 0.5556}, {at: 2.933333, value: 0.6389}, {at: 2.95, value: 0.7127}, {at: 2.966667, value: 0.7765}, {at: 2.983333, value: 0.8306}, {at: 3, value: 0.8755}, {at: 3.016667, value: 0.912}, {at: 3.033333, value: 0.9411}, {at: 3.05, value: 0.9638}, {at: 3.066667, value: 0.981}, {at: 3.083333, value: 0.9937}, {at: 3.1, value: 1.0027}, {at: 3.133333, value: 1.0124}, {at: 3.183333, value: 1.0149}, {at: 3.35, value: 1.0027}, {at: 3.5, value: 0.9998}, {at: 6.983333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 6.983333, value: 59.86}]}
        scale={1.3}
      >
        <Cookie12 id="from" />
        <Cookie9 id="to" />
      </Morph>
    </Group>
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
    <Group
      id="cookie5"
      opacity={[{at: 0.566667, value: 0}, {at: 1.066667, value: 1, ease: "out(2)"}]}
      scale={[{at: 0.566667, value: 0.6}, {at: 1.166667, value: 1, ease: "outBack(1.4)"}]}
      x={1700}
      y={[{at: 0, value: 930}, {at: 7, value: 851}]}
    >
      <Morph
        id="shape"
        fill="#e9cdfd"
        progress={[{at: 0, value: 0}, {at: 2.8, value: 0}, {at: 2.816667, value: 0.0245}, {at: 2.833333, value: 0.0862}, {at: 2.85, value: 0.1706}, {at: 2.9, value: 0.464}, {at: 2.916667, value: 0.5556}, {at: 2.933333, value: 0.6389}, {at: 2.95, value: 0.7127}, {at: 2.966667, value: 0.7765}, {at: 2.983333, value: 0.8306}, {at: 3, value: 0.8755}, {at: 3.016667, value: 0.912}, {at: 3.033333, value: 0.9411}, {at: 3.05, value: 0.9638}, {at: 3.066667, value: 0.981}, {at: 3.083333, value: 0.9937}, {at: 3.1, value: 1.0027}, {at: 3.133333, value: 1.0124}, {at: 3.183333, value: 1.0149}, {at: 3.35, value: 1.0027}, {at: 3.5, value: 0.9998}, {at: 6.983333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 6.983333, value: 59.86}]}
        scale={1.3}
      >
        <Cookie12 id="from" />
        <Cookie9 id="to" />
      </Morph>
    </Group>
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
    <Group
      id="cookie10"
      opacity={[{at: 0.983333, value: 0}, {at: 1.483333, value: 1, ease: "out(2)"}]}
      scale={[{at: 0.983333, value: 0.6}, {at: 1.583333, value: 1, ease: "outBack(1.4)"}]}
      x={60}
      y={[{at: 0, value: 300}, {at: 7, value: 226}]}
    >
      <Morph
        id="shape"
        fill="#dde1f9"
        progress={[{at: 0, value: 0}, {at: 2.8, value: 0}, {at: 2.816667, value: 0.0245}, {at: 2.833333, value: 0.0862}, {at: 2.85, value: 0.1706}, {at: 2.9, value: 0.464}, {at: 2.916667, value: 0.5556}, {at: 2.933333, value: 0.6389}, {at: 2.95, value: 0.7127}, {at: 2.966667, value: 0.7765}, {at: 2.983333, value: 0.8306}, {at: 3, value: 0.8755}, {at: 3.016667, value: 0.912}, {at: 3.033333, value: 0.9411}, {at: 3.05, value: 0.9638}, {at: 3.066667, value: 0.981}, {at: 3.083333, value: 0.9937}, {at: 3.1, value: 1.0027}, {at: 3.133333, value: 1.0124}, {at: 3.183333, value: 1.0149}, {at: 3.35, value: 1.0027}, {at: 3.5, value: 0.9998}, {at: 6.983333, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 6.983333, value: 59.86}]}
        scale={1.3}
      >
        <Cookie12 id="from" />
        <Cookie9 id="to" />
      </Morph>
    </Group>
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
    <Group
      id="loader12"
      opacity={0.75}
      scale={[{at: 1.15, value: 0}, {at: 1.75, value: 1, ease: "outBack(1.4)"}]}
      x={1900}
      y={[{at: 0, value: 780}, {at: 7, value: 715}]}
    >
      <Morph
        id="shape"
        fill="#b0bff4"
        progress={[{at: 0, value: 0}, {at: 0.033333, value: 0.0049}, {at: 0.05, value: 0.0108}, {at: 0.083333, value: 0.0287}, {at: 0.133333, value: 0.069}, {at: 0.183333, value: 0.122}, {at: 0.233333, value: 0.1847}, {at: 0.283333, value: 0.254}, {at: 0.466667, value: 0.5274}, {at: 0.55, value: 0.6453}, {at: 0.633333, value: 0.7519}, {at: 0.716667, value: 0.8441}, {at: 0.8, value: 0.9208}, {at: 0.883333, value: 0.9818}, {at: 0.966667, value: 1.0278}, {at: 1.05, value: 1.0603}, {at: 1.116667, value: 1.0777}, {at: 1.183333, value: 1.0885}, {at: 1.25, value: 1.0938}, {at: 1.316667, value: 1.0946}, {at: 1.4, value: 1.0906}, {at: 1.5, value: 1.0808}, {at: 1.833333, value: 1.0352}, {at: 1.983333, value: 1.0177}, {at: 2.116667, value: 1.0059}, {at: 2.266667, value: 0.9972}, {at: 2.566667, value: 0.991}, {at: 3.033333, value: 0.9954}, {at: 3.066667, value: 1.0008}, {at: 3.1, value: 1.0151}, {at: 3.133333, value: 1.0372}, {at: 3.166667, value: 1.0661}, {at: 3.2, value: 1.1006}, {at: 3.25, value: 1.1609}, {at: 3.333333, value: 1.2769}, {at: 3.483333, value: 1.5027}, {at: 3.566667, value: 1.6228}, {at: 3.65, value: 1.7322}, {at: 3.733333, value: 1.8276}, {at: 3.816667, value: 1.9076}, {at: 3.9, value: 1.9717}, {at: 3.983333, value: 2.0205}, {at: 4.033333, value: 2.0431}, {at: 4.083333, value: 2.061}, {at: 4.15, value: 2.0783}, {at: 4.216667, value: 2.0891}, {at: 4.283333, value: 2.0943}, {at: 4.366667, value: 2.0946}, {at: 4.533333, value: 2.081}, {at: 5, value: 2.0193}, {at: 5.266667, value: 1.9987}, {at: 5.5, value: 1.9917}, {at: 5.783333, value: 1.9918}, {at: 6.066667, value: 1.9954}, {at: 6.083333, value: 1.9969}, {at: 6.116667, value: 2.0069}, {at: 6.15, value: 2.0253}, {at: 6.2, value: 2.0661}, {at: 6.233333, value: 2.1006}, {at: 6.283333, value: 2.1609}, {at: 6.366667, value: 2.2769}, {at: 6.516667, value: 2.5027}, {at: 6.583333, value: 2.5995}, {at: 6.65, value: 2.69}, {at: 6.716667, value: 2.7722}, {at: 6.783333, value: 2.8449}, {at: 6.85, value: 2.9076}, {at: 6.916667, value: 2.9601}, {at: 6.983333, value: 3.0027}]}
        rotate={[{at: 0, value: 0}, {at: 0.016667, value: 0.3872}, {at: 0.033333, value: 0.9903}, {at: 0.05, value: 1.7956}, {at: 0.066667, value: 2.7901}, {at: 0.083333, value: 3.9608}, {at: 0.1, value: 5.2951}, {at: 0.116667, value: 6.7809}, {at: 0.133333, value: 8.4061}, {at: 0.15, value: 10.16}, {at: 0.166667, value: 12.03}, {at: 0.183333, value: 14}, {at: 0.2, value: 16.08}, {at: 0.233333, value: 20.47}, {at: 0.25, value: 22.76}, {at: 0.283333, value: 27.53}, {at: 0.333333, value: 34.96}, {at: 0.416667, value: 47.64}, {at: 0.466667, value: 55.16}, {at: 0.516667, value: 62.45}, {at: 0.55, value: 67.15}, {at: 0.6, value: 73.87}, {at: 0.633333, value: 78.11}, {at: 0.666667, value: 82.14}, {at: 0.683333, value: 84.08}, {at: 0.716667, value: 87.78}, {at: 0.75, value: 91.27}, {at: 0.766667, value: 92.92}, {at: 0.8, value: 96.06}, {at: 0.833333, value: 98.97}, {at: 0.85, value: 100.34}, {at: 0.883333, value: 102.92}, {at: 0.916667, value: 105.28}, {at: 0.933333, value: 106.38}, {at: 0.966667, value: 108.43}, {at: 1, value: 110.29}, {at: 1.05, value: 112.73}, {at: 1.083333, value: 114.14}, {at: 1.116667, value: 115.4}, {at: 1.15, value: 116.5}, {at: 1.183333, value: 117.47}, {at: 1.216667, value: 118.32}, {at: 1.25, value: 119.05}, {at: 1.316667, value: 120.22}, {at: 1.35, value: 120.68}, {at: 1.4, value: 121.23}, {at: 1.5, value: 122}, {at: 1.583333, value: 122.41}, {at: 1.833333, value: 123.39}, {at: 1.983333, value: 124.28}, {at: 2.116667, value: 125.42}, {at: 2.183333, value: 126.12}, {at: 2.266667, value: 127.11}, {at: 2.4, value: 128.92}, {at: 2.566667, value: 131.5}, {at: 2.75, value: 134.6}, {at: 3.033333, value: 139.59}, {at: 3.05, value: 140}, {at: 3.066667, value: 140.62}, {at: 3.083333, value: 141.44}, {at: 3.1, value: 142.46}, {at: 3.116667, value: 143.65}, {at: 3.133333, value: 145}, {at: 3.15, value: 146.5}, {at: 3.166667, value: 148.15}, {at: 3.183333, value: 149.92}, {at: 3.2, value: 151.8}, {at: 3.216667, value: 153.8}, {at: 3.25, value: 158.06}, {at: 3.283333, value: 162.62}, {at: 3.333333, value: 169.87}, {at: 3.366667, value: 174.88}, {at: 3.483333, value: 192.66}, {at: 3.533333, value: 200.06}, {at: 3.566667, value: 204.84}, {at: 3.616667, value: 211.71}, {at: 3.65, value: 216.06}, {at: 3.683333, value: 220.21}, {at: 3.7, value: 222.2}, {at: 3.733333, value: 226.03}, {at: 3.766667, value: 229.62}, {at: 3.783333, value: 231.34}, {at: 3.816667, value: 234.59}, {at: 3.85, value: 237.62}, {at: 3.866667, value: 239.05}, {at: 3.9, value: 241.73}, {at: 3.933333, value: 244.2}, {at: 3.95, value: 245.36}, {at: 3.983333, value: 247.51}, {at: 4.033333, value: 250.36}, {at: 4.083333, value: 252.8}, {at: 4.116667, value: 254.21}, {at: 4.15, value: 255.45}, {at: 4.183333, value: 256.56}, {at: 4.216667, value: 257.52}, {at: 4.25, value: 258.36}, {at: 4.283333, value: 259.09}, {at: 4.316667, value: 259.72}, {at: 4.366667, value: 260.49}, {at: 4.45, value: 261.42}, {at: 4.533333, value: 262.02}, {at: 4.616667, value: 262.42}, {at: 4.85, value: 263.31}, {at: 5, value: 264.16}, {at: 5.133333, value: 265.25}, {at: 5.266667, value: 266.69}, {at: 5.383333, value: 268.2}, {at: 5.5, value: 269.91}, {at: 5.633333, value: 272.05}, {at: 5.783333, value: 274.6}, {at: 6.066667, value: 279.59}, {at: 6.083333, value: 280}, {at: 6.1, value: 280.62}, {at: 6.116667, value: 281.44}, {at: 6.133333, value: 282.46}, {at: 6.15, value: 283.65}, {at: 6.166667, value: 285}, {at: 6.183333, value: 286.5}, {at: 6.2, value: 288.15}, {at: 6.216667, value: 289.92}, {at: 6.233333, value: 291.8}, {at: 6.25, value: 293.8}, {at: 6.283333, value: 298.06}, {at: 6.316667, value: 302.62}, {at: 6.366667, value: 309.87}, {at: 6.4, value: 314.88}, {at: 6.516667, value: 332.66}, {at: 6.55, value: 337.62}, {at: 6.583333, value: 342.47}, {at: 6.616667, value: 347.18}, {at: 6.65, value: 351.71}, {at: 6.683333, value: 356.06}, {at: 6.716667, value: 360.21}, {at: 6.75, value: 364.14}, {at: 6.783333, value: 367.85}, {at: 6.816667, value: 371.34}, {at: 6.85, value: 374.59}, {at: 6.883333, value: 377.62}, {at: 6.916667, value: 380.42}, {at: 6.95, value: 383}, {at: 6.983333, value: 385.36}]}
        scale={0.6952}
      >
        <SoftBurst id="s0" />
        <Cookie9 id="s1" />
        <Pentagon id="s2" />
        <Pill id="s3" />
        <Sunny id="s4" />
      </Morph>
    </Group>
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
    <Group id="rec@clip" mask="alpha">
      <Rect id="box" fill="#fff" h={790} radius={26} w={1264} x={960} y={540} />
      <Video
        id="rec"
        h={790}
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
