import PromoPostcardWorld from "./postcard-world.tsx";

export default () => (
  <Group id="root">
    <Rect id="postcard-ground" duration={5.4} fill="#faf8fe" h={1080} w={1920} x={960} y={540} />
    <PromoPostcardWorld
      id="postcard-world"
      blur={[{at: 0, value: 0}, {at: 5, value: 0}, {at: 5.033333, value: 1.41}, {at: 5.066667, value: 5.49}, {at: 5.1, value: 12.35}, {at: 5.133333, value: 21.95}, {at: 5.166667, value: 34.29}, {at: 5.2, value: 40}, {at: 5.366667, value: 40}]}
      duration={5.4}
    />
  </Group>
);
