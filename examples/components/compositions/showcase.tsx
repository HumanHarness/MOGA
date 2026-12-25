import ShowcaseStatsFrame from './showcase/stats-frame.tsx';
import ShowcaseListFrame from './showcase/list-frame.tsx';
import ShowcaseNavFrame from './showcase/nav-frame.tsx';
import ShowcaseShapesFrame from './showcase/shapes-frame.tsx';

export const meta = { title: 'Project components in M3E' };

export default (
  <Composition id="showcase" background="{md.sys.color.surface}" duration={17} fps={30} height={1080} seed="classic-blue" variant="tonal-spot" width={1920}>
    <Group id="stats">
      <Group id="stats-look">
        <ShowcaseStatsFrame
          id="stats-frame"
          duration={4.5}
          opacity={[
            { at: 0, value: 1 },
            { at: 4.1, value: 1 },
            { at: 4.2, value: 0.2 },
            { at: 4.233333, value: 0 },
            { at: 4.466667, value: 0 },
          ]}
        />
      </Group>
    </Group>
    <Group id="list">
      <Group id="list-look">
        <ShowcaseListFrame
          id="list-frame"
          duration={5}
          opacity={[
            { at: 0, value: 0 },
            { at: 0.266667, value: 0 },
            { at: 0.3, value: 0.3704 },
            { at: 0.333333, value: 0.8642 },
            { at: 0.366667, value: 1 },
            { at: 4.966667, value: 1 },
          ]}
          start={4}
        />
      </Group>
    </Group>
    <Group id="nav">
      <Group id="nav-look">
        <ShowcaseNavFrame
          id="nav-frame"
          duration={4.5}
          opacity={[
            { at: 0, value: 0 },
            { at: 0.266667, value: 0 },
            { at: 0.3, value: 0.3704 },
            { at: 0.333333, value: 0.8642 },
            { at: 0.366667, value: 1 },
            { at: 4.466667, value: 1 },
          ]}
          start={8.5}
        />
      </Group>
    </Group>
    <Group id="shapes">
      <Group id="shapes-look">
        <ShowcaseShapesFrame
          id="shapes-frame"
          duration={4.5}
          opacity={[
            { at: 0, value: 0 },
            { at: 0.266667, value: 0 },
            { at: 0.3, value: 0.3704 },
            { at: 0.333333, value: 0.8642 },
            { at: 0.366667, value: 1 },
            { at: 4.466667, value: 1 },
          ]}
          start={12.5}
        />
      </Group>
    </Group>
  </Composition>
);
