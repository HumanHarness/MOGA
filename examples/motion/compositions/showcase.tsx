import EndCard from '@moga/motion/end-card.tsx';
import ShowcaseTitle from './showcase/title.tsx';
import ShowcaseInterviewWorld from './showcase/interview-world.tsx';
import ShowcaseList from './showcase/list.tsx';
import ShowcaseQuote from './showcase/quote.tsx';

export const meta = { title: 'Motion components' };

export default (
  <Composition id="showcase" background="{md.sys.color.surface}" duration={32} fps={30} height={1080} seed="classic-blue" variant="tonal-spot" width={1920}>
    <Group id="opening">
      <Group id="opening-look">
        <Group id="opening-frame">
          <Group id="opening-world">
            <ShowcaseTitle id="title@time" duration={5.4} offset={0} start={0} time={(t) => min(t + 0, 4.9999)} />
          </Group>
        </Group>
      </Group>
    </Group>
    <Group id="interview">
      <Group id="interview-look">
        <Group id="interview-frame">
          <ShowcaseInterviewWorld
            id="interview-world"
            duration={7.9}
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
              { at: 7.866667, value: 1 },
            ]}
            start={5}
          />
        </Group>
      </Group>
    </Group>
    <Group id="steps">
      <Group id="steps-look">
        <Group id="steps-frame">
          <Group id="steps-world">
            <ShowcaseList
              id="list@time"
              duration={7.9}
              offset={0}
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
                { at: 7.866667, value: 1 },
              ]}
              start={12.5}
              time={(t) => min(t + 0, 7.4999)}
            />
          </Group>
        </Group>
      </Group>
    </Group>
    <Group id="words">
      <Group id="words-look">
        <Group id="words-frame">
          <Group id="words-world">
            <ShowcaseQuote
              id="quote@time"
              duration={7.4}
              offset={0}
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
                { at: 7.366667, value: 1 },
              ]}
              start={20}
              time={(t) => min(t + 0, 6.9999)}
            />
          </Group>
        </Group>
      </Group>
    </Group>
    <Group id="close">
      <Group id="close-look">
        <Group id="close-frame">
          <Group id="close-world">
            <EndCard
              id="end"
              duration={5}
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
                { at: 4.966667, value: 1 },
              ]}
              press={[
                { at: 0, value: 0 },
                { at: 2.8, value: 0 },
                { at: 2.833333, value: 0.6086 },
                { at: 2.866667, value: 0.9161 },
                { at: 2.966667, value: 0.9996 },
                { at: 3, value: 0.7056 },
                { at: 3.033333, value: 0.2616 },
                { at: 3.066667, value: -0.0111 },
                { at: 3.1, value: -0.0936 },
                { at: 3.233333, value: 0.0085 },
                { at: 4.066667, value: 0 },
                { at: 4.1, value: 0 },
                { at: 4.166667, value: 0 },
                { at: 4.966667, value: 0 },
              ]}
              start={27}
              x={960}
              y={540}
            />
          </Group>
        </Group>
      </Group>
    </Group>
  </Composition>
);
