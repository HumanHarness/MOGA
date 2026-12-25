import TeaserSlashIntroFrame from './teaser-slash/intro-frame.tsx';
import TeaserSlashSlashFrame from './teaser-slash/slash-frame.tsx';
import TeaserSlashChipFrame from './teaser-slash/chip-frame.tsx';
import TeaserSlashEndcardFrame from './teaser-slash/endcard-frame.tsx';

export const meta = { title: 'Tobs · / 调用 Skill' };

export default (
  <Composition
    id="teaser-slash"
    background="{md.sys.color.surface}"
    duration={12.666667}
    fps={30}
    height={1080}
    seed="classic-blue"
    variant="tonal-spot"
    width={1920}
  >
    <Group id="intro">
      <Group id="intro-look">
        <TeaserSlashIntroFrame
          id="intro-frame"
          duration={3.1667}
          x={[
            { at: 0, value: 0 },
            { at: 2.666667, value: 0 },
            { at: 2.7, value: -0.8 },
            { at: 2.733333, value: -6.37 },
            { at: 2.766667, value: -21.5 },
            { at: 2.8, value: -50.97 },
            { at: 2.833333, value: -99.56 },
            { at: 2.866667, value: -172.03 },
            { at: 2.9, value: -273.18 },
            { at: 2.933333, value: -398.82 },
            { at: 2.966667, value: -499.97 },
            { at: 3, value: -572.44 },
            { at: 3.033333, value: -621.03 },
            { at: 3.066667, value: -650.5 },
            { at: 3.1, value: -665.63 },
            { at: 3.133333, value: -671.2 },
          ]}
        />
      </Group>
    </Group>
    <Group id="slash">
      <Group id="slash-look">
        <TeaserSlashSlashFrame
          id="slash-frame"
          duration={3.7333}
          start={2.6667}
          x={[
            { at: 0, value: 1920 },
            { at: 0.033333, value: 1917.72 },
            { at: 0.066667, value: 1901.8 },
            { at: 0.1, value: 1858.56 },
            { at: 0.133333, value: 1774.36 },
            { at: 0.166667, value: 1635.56 },
            { at: 0.2, value: 1428.48 },
            { at: 0.233333, value: 1139.48 },
            { at: 0.266667, value: 780.52 },
            { at: 0.3, value: 491.52 },
            { at: 0.333333, value: 284.44 },
            { at: 0.366667, value: 145.64 },
            { at: 0.4, value: 61.44 },
            { at: 0.433333, value: 18.2 },
            { at: 0.466667, value: 2.28 },
            { at: 0.5, value: 0 },
            { at: 3.7, value: 0 },
          ]}
        />
      </Group>
    </Group>
    <Group id="chip">
      <Group id="chip-look">
        <TeaserSlashChipFrame
          id="chip-frame"
          duration={3.8333}
          opacity={[
            { at: 0, value: 0 },
            { at: 0.033333, value: 0.0023 },
            { at: 0.066667, value: 0.0185 },
            { at: 0.1, value: 0.0625 },
            { at: 0.133333, value: 0.1481 },
            { at: 0.166667, value: 0.2894 },
            { at: 0.233333, value: 0.7106 },
            { at: 0.266667, value: 0.8519 },
            { at: 0.3, value: 0.9375 },
            { at: 0.333333, value: 0.9815 },
            { at: 0.366667, value: 0.9977 },
            { at: 0.4, value: 1 },
            { at: 3.8, value: 1 },
          ]}
          scale={[
            { at: 0, value: 1 },
            { at: 3.333333, value: 1 },
            { at: 3.4, value: 1.0011 },
            { at: 3.433333, value: 1.0038 },
            { at: 3.466667, value: 1.0091 },
            { at: 3.5, value: 1.0178 },
            { at: 3.533333, value: 1.0307 },
            { at: 3.566667, value: 1.0488 },
            { at: 3.6, value: 1.0712 },
            { at: 3.633333, value: 1.0893 },
            { at: 3.666667, value: 1.1022 },
            { at: 3.7, value: 1.1109 },
            { at: 3.733333, value: 1.1162 },
            { at: 3.766667, value: 1.1189 },
            { at: 3.8, value: 1.1199 },
          ]}
          start={6}
          x={960}
          y={540}
        />
      </Group>
    </Group>
    <Group id="endcard">
      <Group id="endcard-look">
        <TeaserSlashEndcardFrame
          id="endcard-frame"
          duration={3.3333}
          opacity={[
            { at: 0, value: 0 },
            { at: 0.033333, value: 0.0012 },
            { at: 0.066667, value: 0.0095 },
            { at: 0.1, value: 0.032 },
            { at: 0.133333, value: 0.0759 },
            { at: 0.166667, value: 0.1481 },
            { at: 0.2, value: 0.256 },
            { at: 0.233333, value: 0.4065 },
            { at: 0.266667, value: 0.5935 },
            { at: 0.3, value: 0.744 },
            { at: 0.333333, value: 0.8519 },
            { at: 0.366667, value: 0.9241 },
            { at: 0.4, value: 0.968 },
            { at: 0.433333, value: 0.9905 },
            { at: 0.466667, value: 0.9988 },
            { at: 0.5, value: 1 },
            { at: 3.3, value: 1 },
          ]}
          scale={[
            { at: 0, value: 0.92 },
            { at: 0.066667, value: 0.9208 },
            { at: 0.1, value: 0.9226 },
            { at: 0.133333, value: 0.9261 },
            { at: 0.166667, value: 0.9319 },
            { at: 0.2, value: 0.9405 },
            { at: 0.233333, value: 0.9525 },
            { at: 0.266667, value: 0.9675 },
            { at: 0.3, value: 0.9795 },
            { at: 0.333333, value: 0.9881 },
            { at: 0.366667, value: 0.9939 },
            { at: 0.4, value: 0.9974 },
            { at: 0.433333, value: 0.9992 },
            { at: 0.5, value: 1 },
            { at: 3.3, value: 1 },
          ]}
          start={9.3333}
          x={960}
          y={540}
        />
      </Group>
    </Group>
  </Composition>
);
