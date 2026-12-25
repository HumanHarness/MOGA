import LogoDraw from '@moga/launch/logo-draw.tsx';
import ShowcaseCdEl from './showcase/cd-el.tsx';
import ShowcaseLogoEl from './showcase/logo-el.tsx';
import ShowcaseClaimEl from './showcase/claim-el.tsx';
import ShowcaseNameEl from './showcase/name-el.tsx';
import ShowcaseUrlEl from './showcase/url-el.tsx';

export const meta = { title: 'Launch' };

export default (
  <Composition id="showcase" background="{md.sys.color.surface}" duration={24.8} fps={30} height={1080} seed="classic-blue" variant="tonal-spot" width={1920}>
    <Group id="countdown">
      <Group id="countdown-look">
        <Group id="countdown-frame">
          <Group id="countdown-world">
            <ShowcaseCdEl id="cd-el@time" duration={5.5} offset={0} start={0} time={(t) => min(t + 0, 5.1999)} />
          </Group>
        </Group>
      </Group>
    </Group>
    <Group id="logo">
      <Group id="logo-look">
        <Group id="logo-frame">
          <Group id="logo-world">
            <ShowcaseLogoEl
              id="logo-el@time"
              duration={4.3}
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
                { at: 4.266667, value: 1 },
              ]}
              start={5.2}
              time={(t) => min(t + 0, 3.9999)}
            />
          </Group>
        </Group>
      </Group>
    </Group>
    <Group id="claim">
      <Group id="claim-look">
        <Group id="claim-frame">
          <Group id="claim-world">
            <ShowcaseClaimEl
              id="claim-el@time"
              duration={3.7}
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
                { at: 3.666667, value: 1 },
              ]}
              start={9.2}
              time={(t) => min(t + 0, 3.3999)}
            />
          </Group>
        </Group>
      </Group>
    </Group>
    <Group id="name">
      <Group id="name-look">
        <Group id="name-frame">
          <Group id="name-world">
            <ShowcaseNameEl
              id="name-el@time"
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
              start={12.6}
              time={(t) => min(t + 0, 4.1999)}
            />
          </Group>
        </Group>
      </Group>
    </Group>
    <Group id="url">
      <Group id="url-look">
        <Group id="url-frame">
          <Group id="url-world">
            <ShowcaseUrlEl
              id="url-el@time"
              duration={4.9}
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
                { at: 4.866667, value: 1 },
              ]}
              start={16.8}
              time={(t) => min(t + 0, 4.5999)}
            />
          </Group>
        </Group>
      </Group>
    </Group>
    <Group id="mark">
      <Group id="mark-look">
        <Group id="mark-frame">
          <Group id="mark-world">
            <LogoDraw
              id="mark-el"
              duration={3.4}
              name=""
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
                { at: 3.366667, value: 1 },
              ]}
              size={360}
              start={21.4}
              x={960}
              y={540}
            />
          </Group>
        </Group>
      </Group>
    </Group>
  </Composition>
);
