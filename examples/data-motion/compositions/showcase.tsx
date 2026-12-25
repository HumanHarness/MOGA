import BarChart from '@moga/data-motion/bar-chart.tsx';
import ShowcaseBarsEl from './showcase/bars-el.tsx';
import ShowcaseLineEl from './showcase/line-el.tsx';
import ShowcaseRingsWorld from './showcase/rings-world.tsx';
import ShowcaseCountEl from './showcase/count-el.tsx';
import ShowcaseTilesWorld from './showcase/tiles-world.tsx';
import ShowcaseDumbbellEl from './showcase/dumbbell-el.tsx';
import ShowcaseGridEl from './showcase/grid-el.tsx';

export const meta = { title: 'Data motion' };

export default (
  <Composition id="showcase" background="{md.sys.color.surface}" duration={38.7} fps={30} height={1080} seed="classic-blue" variant="tonal-spot" width={1920}>
    <Group id="bars">
      <Group id="bars-look">
        <Group id="bars-frame">
          <Group id="bars-world">
            <ShowcaseBarsEl id="bars-el@time" duration={5.3} offset={0} start={0} time={(t) => min(t + 0, 4.9999)} />
          </Group>
        </Group>
      </Group>
    </Group>
    <Group id="line">
      <Group id="line-look">
        <Group id="line-frame">
          <Group id="line-world">
            <ShowcaseLineEl
              id="line-el@time"
              duration={5.8}
              offset={0}
              opacity={[
                { at: 0, value: 0 },
                { at: 0.033333, value: 0.0055 },
                { at: 0.066667, value: 0.0439 },
                { at: 0.1, value: 0.1481 },
                { at: 0.133333, value: 0.3512 },
                { at: 0.166667, value: 0.6488 },
                { at: 0.2, value: 0.8519 },
                { at: 0.233333, value: 0.9561 },
                { at: 0.266667, value: 0.9945 },
                { at: 0.3, value: 1 },
                { at: 5.766667, value: 1 },
              ]}
              start={5}
              time={(t) => min(t + 0, 5.4999)}
            />
          </Group>
        </Group>
      </Group>
    </Group>
    <Group id="rings">
      <Group id="rings-look">
        <Group id="rings-frame">
          <ShowcaseRingsWorld
            id="rings-world"
            duration={4.8}
            opacity={[
              { at: 0, value: 0 },
              { at: 0.033333, value: 0.0055 },
              { at: 0.066667, value: 0.0439 },
              { at: 0.1, value: 0.1481 },
              { at: 0.133333, value: 0.3512 },
              { at: 0.166667, value: 0.6488 },
              { at: 0.2, value: 0.8519 },
              { at: 0.233333, value: 0.9561 },
              { at: 0.266667, value: 0.9945 },
              { at: 0.3, value: 1 },
              { at: 4.766667, value: 1 },
            ]}
            start={10.5}
          />
        </Group>
      </Group>
    </Group>
    <Group id="count">
      <Group id="count-look">
        <Group id="count-frame">
          <Group id="count-world">
            <ShowcaseCountEl
              id="count-el@time"
              duration={4.5}
              offset={0}
              opacity={[
                { at: 0, value: 0 },
                { at: 0.033333, value: 0.0055 },
                { at: 0.066667, value: 0.0439 },
                { at: 0.1, value: 0.1481 },
                { at: 0.133333, value: 0.3512 },
                { at: 0.166667, value: 0.6488 },
                { at: 0.2, value: 0.8519 },
                { at: 0.233333, value: 0.9561 },
                { at: 0.266667, value: 0.9945 },
                { at: 0.3, value: 1 },
                { at: 4.466667, value: 1 },
              ]}
              start={15}
              time={(t) => min(t + 0, 4.1999)}
            />
          </Group>
        </Group>
      </Group>
    </Group>
    <Group id="tiles">
      <Group id="tiles-look">
        <Group id="tiles-frame">
          <ShowcaseTilesWorld
            id="tiles-world"
            duration={4.8}
            opacity={[
              { at: 0, value: 0 },
              { at: 0.033333, value: 0.0055 },
              { at: 0.066667, value: 0.0439 },
              { at: 0.1, value: 0.1481 },
              { at: 0.133333, value: 0.3512 },
              { at: 0.166667, value: 0.6488 },
              { at: 0.2, value: 0.8519 },
              { at: 0.233333, value: 0.9561 },
              { at: 0.266667, value: 0.9945 },
              { at: 0.3, value: 1 },
              { at: 4.766667, value: 1 },
            ]}
            start={19.2}
          />
        </Group>
      </Group>
    </Group>
    <Group id="dumbbell">
      <Group id="dumbbell-look">
        <Group id="dumbbell-frame">
          <Group id="dumbbell-world">
            <ShowcaseDumbbellEl
              id="dumbbell-el@time"
              duration={5.8}
              offset={0}
              opacity={[
                { at: 0, value: 0 },
                { at: 0.033333, value: 0.0055 },
                { at: 0.066667, value: 0.0439 },
                { at: 0.1, value: 0.1481 },
                { at: 0.133333, value: 0.3512 },
                { at: 0.166667, value: 0.6488 },
                { at: 0.2, value: 0.8519 },
                { at: 0.233333, value: 0.9561 },
                { at: 0.266667, value: 0.9945 },
                { at: 0.3, value: 1 },
                { at: 5.766667, value: 1 },
              ]}
              start={23.7}
              time={(t) => min(t + 0, 5.4999)}
            />
          </Group>
        </Group>
      </Group>
    </Group>
    <Group id="grid">
      <Group id="grid-look">
        <Group id="grid-frame">
          <Group id="grid-world">
            <ShowcaseGridEl
              id="grid-el@time"
              duration={4.8}
              offset={0}
              opacity={[
                { at: 0, value: 0 },
                { at: 0.033333, value: 0.0055 },
                { at: 0.066667, value: 0.0439 },
                { at: 0.1, value: 0.1481 },
                { at: 0.133333, value: 0.3512 },
                { at: 0.166667, value: 0.6488 },
                { at: 0.2, value: 0.8519 },
                { at: 0.233333, value: 0.9561 },
                { at: 0.266667, value: 0.9945 },
                { at: 0.3, value: 1 },
                { at: 4.766667, value: 1 },
              ]}
              start={29.2}
              time={(t) => min(t + 0, 4.4999)}
            />
          </Group>
        </Group>
      </Group>
    </Group>
    <Group id="columns">
      <Group id="columns-look">
        <Group id="columns-frame">
          <Group id="columns-world">
            <BarChart
              id="columns-el"
              duration={5}
              height={780}
              hi={3}
              items={['2022', '2023', '2024', '2025']}
              opacity={[
                { at: 0, value: 0 },
                { at: 0.033333, value: 0.0055 },
                { at: 0.066667, value: 0.0439 },
                { at: 0.1, value: 0.1481 },
                { at: 0.133333, value: 0.3512 },
                { at: 0.166667, value: 0.6488 },
                { at: 0.2, value: 0.8519 },
                { at: 0.233333, value: 0.9561 },
                { at: 0.266667, value: 0.9945 },
                { at: 0.3, value: 1 },
                { at: 4.966667, value: 1 },
              ]}
              orient="columns"
              peak={63}
              start={33.7}
              title="Monthly users"
              valueText="{}k"
              values={['18', '26', '41', '63']}
              width={1440}
              x={960}
              y={540}
            />
          </Group>
        </Group>
      </Group>
    </Group>
  </Composition>
);
