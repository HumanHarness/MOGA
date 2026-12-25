// Converted by engine/convert.ts from examples/sample, composition "el-panel-vague-hold". Do not edit; edit the source and convert again.
import SoftBurst from "../../../../library/m3e/soft-burst.tsx";
import Circle from "../../../../library/m3e/circle.tsx";

export default () => (
  <Group id="root">
    <Morph id="shape" fill="#2b3b66" rotate={-60} scale={0.98}>
      <Circle id="from" />
      <SoftBurst id="to" />
    </Morph>
  </Group>
);
