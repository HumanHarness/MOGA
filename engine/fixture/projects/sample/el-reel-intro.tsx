// Converted by engine/convert.ts from examples/sample, composition "el-reel-intro". Do not edit; edit the source and convert again.
import SoftBurst from "../../../library/m3e/soft-burst.tsx";

export default (
  <Composition id="el-reel-intro" width={780} height={440} fps={60} duration={12.5} background="transparent">
    <Rect id="bg" x={390} y={220} w={780} h={440} radius={32} fill="#e8e7f1"  />
    <Rect id="in" x={390} y={244} w={724} h={336} radius={20} fill="#ffffff"  />
    <Rect id="nm" x={92} y={38} w={128} h={40} radius={12} fill="#dde1f9"  />
    <Text id="nmt" text="intro" x={92} y={38} size={22} weight={600} color="#4c5164" align="center" font="flex" />
    <Group id="m" x={390} y={150}>
      <Morph id="shape" scale={0.9} fill="#4e5e8c">
        <SoftBurst id="from" />
        <SoftBurst id="to" />
      </Morph>
    </Group>
    <Rect id="h1" x={390} y={[{ at: 0, value: 225 }, { at: 8.25, value: 225 }, { at: 8.2667, value: 225.98 }, { at: 8.2833, value: 228.27 }, { at: 8.3, value: 231.16 }, { at: 8.3167, value: 234.18 }, { at: 8.3333, value: 237.01 }, { at: 8.35, value: 239.52 }, { at: 8.3667, value: 241.61 }, { at: 8.3833, value: 243.3 }, { at: 8.4, value: 244.61 }, { at: 8.4167, value: 245.58 }, { at: 8.4333, value: 246.27 }, { at: 8.45, value: 246.74 }, { at: 8.4667, value: 247.05 }, { at: 8.4833, value: 247.22 }, { at: 8.5, value: 247.31 }, { at: 8.5333, value: 247.32 }, { at: 8.65, value: 247.06 }, { at: 8.7667, value: 247 }, { at: 12.48, value: 247 }]} w={[{ at: 0, value: 420 }, { at: 8.25, value: 420 }, { at: 8.2667, value: 416.45 }, { at: 8.2833, value: 408.11 }, { at: 8.3, value: 397.59 }, { at: 8.3167, value: 386.63 }, { at: 8.3333, value: 376.31 }, { at: 8.35, value: 367.21 }, { at: 8.3667, value: 359.58 }, { at: 8.3833, value: 353.45 }, { at: 8.4, value: 348.7 }, { at: 8.4167, value: 345.17 }, { at: 8.4333, value: 342.65 }, { at: 8.45, value: 340.93 }, { at: 8.4667, value: 339.84 }, { at: 8.4833, value: 339.2 }, { at: 8.5, value: 338.88 }, { at: 8.5167, value: 338.79 }, { at: 8.5333, value: 338.83 }, { at: 8.6167, value: 339.57 }, { at: 8.65, value: 339.79 }, { at: 8.7, value: 339.96 }, { at: 8.7667, value: 340.02 }, { at: 12.48, value: 340 }]} h={32} radius={9999} fill="#30323b"  />
    <Rect id="h2" x={390} y={269} opacity={[{ at: 0, value: 1 }, { at: 8.3, value: 1 }, { at: 8.3167, value: 0.7257 }, { at: 8.3333, value: 0.3914 }, { at: 8.35, value: 0.1872 }, { at: 8.3667, value: 0.0839 }, { at: 8.3833, value: 0.0361 }, { at: 8.4, value: 0.0151 }, { at: 8.4167, value: 0.0062 }, { at: 8.45, value: 0.001 }, { at: 8.5167, value: 0 }, { at: 12.48, value: 0 }]} w={[{ at: 0, value: 240 }, { at: 8.25, value: 240 }, { at: 8.2667, value: 222.06 }, { at: 8.2833, value: 184.63 }, { at: 8.3, value: 143.31 }, { at: 8.3167, value: 105.71 }, { at: 8.3333, value: 74.74 }, { at: 8.35, value: 50.87 }, { at: 8.3667, value: 33.36 }, { at: 8.3833, value: 21.03 }, { at: 8.4, value: 12.68 }, { at: 8.4167, value: 7.2325 }, { at: 8.4333, value: 3.8128 }, { at: 8.45, value: 1.7629 }, { at: 8.4667, value: 0.6032 }, { at: 8.4833, value: 0 }, { at: 12.48, value: 0 }]} h={32} radius={9999} fill="#30323b"  />
    <Rect id="sub" x={390} y={[{ at: 0, value: 325 }, { at: 8.3, value: 325 }, { at: 8.3167, value: 324.02 }, { at: 8.3333, value: 321.73 }, { at: 8.35, value: 318.84 }, { at: 8.3667, value: 315.82 }, { at: 8.3833, value: 312.99 }, { at: 8.4, value: 310.48 }, { at: 8.4167, value: 308.39 }, { at: 8.4333, value: 306.7 }, { at: 8.45, value: 305.39 }, { at: 8.4667, value: 304.42 }, { at: 8.4833, value: 303.73 }, { at: 8.5, value: 303.26 }, { at: 8.5167, value: 302.95 }, { at: 8.5333, value: 302.78 }, { at: 8.55, value: 302.69 }, { at: 8.5833, value: 302.68 }, { at: 8.7, value: 302.94 }, { at: 8.8167, value: 303 }, { at: 12.48, value: 303 }]} w={300} h={18} radius={9999} fill="#b0b1bc"  />
  </Composition>
);
