import TeaserIntroLook from './teaser/intro-look.tsx';
import TeaserTeamLook from './teaser/team-look.tsx';
import TeaserActionLook from './teaser/action-look.tsx';
import TeaserEndcardLook from './teaser/endcard-look.tsx';

export const meta = { title: 'Tobs teaser' };

export default (
  <Composition id="teaser" background="{md.sys.color.scrim}" duration={10.666667} fps={30} height={1080} seed="classic-blue" variant="tonal-spot" width={1920}>
    <Group id="intro">
      <TeaserIntroLook
        id="intro-look"
        duration={3.0667}
        opacity={[
          { at: 0, value: 1 },
          { at: 2.733333, value: 1 },
          { at: 2.766667, value: 0.8 },
          { at: 2.833333, value: 0.1333 },
          { at: 2.866667, value: 0 },
          { at: 3.033333, value: 0 },
        ]}
        x={960}
        y={540}
      />
    </Group>
    <Group id="team">
      <TeaserTeamLook
        id="team-look"
        duration={3.0667}
        opacity={[
          { at: 0, value: 0 },
          { at: 0.2, value: 0 },
          { at: 0.233333, value: 0.2469 },
          { at: 0.266667, value: 0.8642 },
          { at: 0.3, value: 1 },
          { at: 3.033333, value: 1 },
        ]}
        start={2.6667}
        x={[
          { at: 0, value: 960 },
          { at: 2.666667, value: 960 },
          { at: 2.7, value: 958.44 },
          { at: 2.733333, value: 947.56 },
          { at: 2.766667, value: 918 },
          { at: 2.8, value: 860.44 },
          { at: 2.833333, value: 765.56 },
          { at: 2.9, value: 482.44 },
          { at: 2.933333, value: 387.56 },
          { at: 2.966667, value: 330 },
          { at: 3, value: 300.44 },
          { at: 3.033333, value: 289.56 },
        ]}
        y={540}
      />
    </Group>
    <Group id="action">
      <TeaserActionLook
        id="action-look"
        duration={3.1667}
        scale={[
          { at: 0, value: 1 },
          { at: 2.666667, value: 1 },
          { at: 2.733333, value: 1.0011 },
          { at: 2.766667, value: 1.0038 },
          { at: 2.8, value: 1.0091 },
          { at: 2.833333, value: 1.0178 },
          { at: 2.866667, value: 1.0307 },
          { at: 2.9, value: 1.0488 },
          { at: 2.933333, value: 1.0712 },
          { at: 2.966667, value: 1.0893 },
          { at: 3, value: 1.1022 },
          { at: 3.033333, value: 1.1109 },
          { at: 3.066667, value: 1.1162 },
          { at: 3.1, value: 1.1189 },
          { at: 3.133333, value: 1.1199 },
        ]}
        start={5.3333}
        x={[
          { at: 0, value: 2880 },
          { at: 0.033333, value: 2875.56 },
          { at: 0.066667, value: 2844.44 },
          { at: 0.1, value: 2760 },
          { at: 0.133333, value: 2595.56 },
          { at: 0.166667, value: 2324.44 },
          { at: 0.233333, value: 1515.56 },
          { at: 0.266667, value: 1244.44 },
          { at: 0.3, value: 1080 },
          { at: 0.333333, value: 995.56 },
          { at: 0.366667, value: 964.44 },
          { at: 0.4, value: 960 },
          { at: 3.133333, value: 960 },
        ]}
        y={540}
      />
    </Group>
    <Group id="endcard">
      <TeaserEndcardLook
        id="endcard-look"
        duration={2.6667}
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
          { at: 2.633333, value: 1 },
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
          { at: 2.633333, value: 1 },
        ]}
        start={8}
        x={960}
        y={540}
      />
    </Group>
  </Composition>
);
