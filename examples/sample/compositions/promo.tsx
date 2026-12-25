import PromoPostcardFrame from "./promo/postcard-frame.tsx";
import PromoMaterialFrame from "./promo/material-frame.tsx";
import PromoEndFrame from "./promo/end-frame.tsx";

export const meta = {"title":"MOGA 宣传片（样例）"};

export default (
  <Composition
    id="promo"
    background="{md.sys.color.surface}"
    duration={15}
    fps={30}
    height={1080}
    seed="classic-blue"
    variant="tonal-spot"
    width={1920}
  >
    <Group id="postcard">
      <Group id="postcard-look">
        <PromoPostcardFrame
          id="postcard-frame"
          duration={5.4}
          opacity={[{at: 0, value: 1}, {at: 5.066667, value: 1}, {at: 5.1, value: 0.8}, {at: 5.166667, value: 0.1333}, {at: 5.2, value: 0}, {at: 5.366667, value: 0}]}
        />
      </Group>
    </Group>
    <Group id="material">
      <Group id="material-look">
        <PromoMaterialFrame
          id="material-frame"
          duration={5.9}
          opacity={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.233333, value: 0.2469}, {at: 0.266667, value: 0.8642}, {at: 0.3, value: 1}, {at: 5.866667, value: 1}]}
          start={5}
        />
      </Group>
    </Group>
    <Group id="end">
      <Group id="end-look">
        <PromoEndFrame
          id="end-frame"
          duration={4.5}
          opacity={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.233333, value: 0.2469}, {at: 0.266667, value: 0.8642}, {at: 0.3, value: 1}, {at: 4.466667, value: 1}]}
          start={10.5}
        />
      </Group>
    </Group>
    <Audio id="music" duration={15} fadeIn={0.2} fadeOut={1.5} src="media/music.mp3" volume={0.6} />
  </Composition>
);
