import ChapterCard from '@moga/callouts/chapter-card.tsx';
import ShowcaseChapterEl from './showcase/chapter-el.tsx';
import ShowcaseHlEl from './showcase/hl-el.tsx';
import ShowcaseUlEl from './showcase/ul-el.tsx';
import ShowcaseCiEl from './showcase/ci-el.tsx';
import ShowcaseArrowWorld from './showcase/arrow-world.tsx';
import ShowcaseStepsEl from './showcase/steps-el.tsx';
import ShowcaseHubEl from './showcase/hub-el.tsx';

export const meta = { title: 'Callouts' };

export default (
  <Composition id="showcase" background="{md.sys.color.surface}" duration={31.4} fps={30} height={1080} seed="classic-blue" variant="tonal-spot" width={1920}>
    <Group id="chapter">
      <Group id="chapter-look">
        <Group id="chapter-frame">
          <Group id="chapter-world">
            <ShowcaseChapterEl id="chapter-el@time" duration={3.9} offset={0} start={0} time={(t) => min(t + 0, 3.5999)} />
          </Group>
        </Group>
      </Group>
    </Group>
    <Group id="highlight">
      <Group id="highlight-look">
        <Group id="highlight-frame">
          <Group id="highlight-world">
            <ShowcaseHlEl
              id="hl-el@time"
              duration={4.1}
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
                { at: 4.066667, value: 1 },
              ]}
              start={3.6}
              time={(t) => min(t + 0, 3.7999)}
            />
          </Group>
        </Group>
      </Group>
    </Group>
    <Group id="underline">
      <Group id="underline-look">
        <Group id="underline-frame">
          <Group id="underline-world">
            <ShowcaseUlEl
              id="ul-el@time"
              duration={3.9}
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
                { at: 3.866667, value: 1 },
              ]}
              start={7.4}
              time={(t) => min(t + 0, 3.5999)}
            />
          </Group>
        </Group>
      </Group>
    </Group>
    <Group id="circle">
      <Group id="circle-look">
        <Group id="circle-frame">
          <Group id="circle-world">
            <ShowcaseCiEl
              id="ci-el@time"
              duration={3.9}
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
                { at: 3.866667, value: 1 },
              ]}
              start={11}
              time={(t) => min(t + 0, 3.5999)}
            />
          </Group>
        </Group>
      </Group>
    </Group>
    <Group id="arrow">
      <Group id="arrow-look">
        <Group id="arrow-frame">
          <ShowcaseArrowWorld
            id="arrow-world"
            duration={4.3}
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
            start={14.6}
          />
        </Group>
      </Group>
    </Group>
    <Group id="steps">
      <Group id="steps-look">
        <Group id="steps-frame">
          <Group id="steps-world">
            <ShowcaseStepsEl
              id="steps-el@time"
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
              start={18.6}
              time={(t) => min(t + 0, 4.5999)}
            />
          </Group>
        </Group>
      </Group>
    </Group>
    <Group id="hub">
      <Group id="hub-look">
        <Group id="hub-frame">
          <Group id="hub-world">
            <ShowcaseHubEl
              id="hub-el@time"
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
              start={23.2}
              time={(t) => min(t + 0, 4.5999)}
            />
          </Group>
        </Group>
      </Group>
    </Group>
    <Group id="chapter2">
      <Group id="chapter2-look">
        <Group id="chapter2-frame">
          <Group id="chapter2-world">
            <ChapterCard
              id="chapter2-el"
              align="center"
              duration={3.6}
              number="03"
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
                { at: 3.566667, value: 1 },
              ]}
              start={27.8}
              title="Share the cut"
              x={960}
              y={540}
            />
          </Group>
        </Group>
      </Group>
    </Group>
  </Composition>
);
