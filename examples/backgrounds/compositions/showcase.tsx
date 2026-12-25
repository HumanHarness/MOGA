import ShowcaseMeshBg from './showcase/mesh-bg.tsx';
import ShowcaseVividWorld from './showcase/vivid-world.tsx';
import ShowcaseDotsWorld from './showcase/dots-world.tsx';
import ShowcaseCloudsWorld from './showcase/clouds-world.tsx';
import ShowcaseSweepWorld from './showcase/sweep-world.tsx';
import ShowcaseHalftoneWorld from './showcase/halftone-world.tsx';
import ShowcaseFilmWorld from './showcase/film-world.tsx';

export const meta = { title: 'Backgrounds' };

export default (
  <Composition id="showcase" background="{md.sys.color.surface}" duration={31.1} fps={30} height={1080} seed="classic-blue" variant="tonal-spot" width={1920}>
    <Group id="mesh">
      <Group id="mesh-look">
        <Group id="mesh-frame">
          <Group id="mesh-world">
            <ShowcaseMeshBg id="mesh-bg@time" duration={4.9} offset={0} start={0} time={(t) => min(t + 0, 4.4999)} />
            <Text
              id="mesh-t"
              align="center"
              color="{md.sys.color.on-surface}"
              duration={4.9}
              opacity={[
                { at: 0.5, value: 0 },
                { at: 1, value: 1, ease: 'out(2)' },
              ]}
              size={112}
              split="words"
              stagger={0.0333}
              text="Calm, then a lift"
              weight={700}
              x={960}
              y={[
                { at: 0.5, value: 600 },
                { at: 1.2, value: 540, ease: 'out(3)' },
              ]}
            />
          </Group>
        </Group>
      </Group>
    </Group>
    <Group id="vivid">
      <Group id="vivid-look">
        <Group id="vivid-frame">
          <ShowcaseVividWorld
            id="vivid-world"
            duration={4.6}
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
              { at: 4.566667, value: 1 },
            ]}
            start={4.5}
          />
        </Group>
      </Group>
    </Group>
    <Group id="dots">
      <Group id="dots-look">
        <Group id="dots-frame">
          <ShowcaseDotsWorld
            id="dots-world"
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
            start={8.7}
          />
        </Group>
      </Group>
    </Group>
    <Group id="clouds">
      <Group id="clouds-look">
        <Group id="clouds-frame">
          <ShowcaseCloudsWorld
            id="clouds-world"
            duration={4.4}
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
              { at: 4.366667, value: 1 },
            ]}
            start={13.3}
          />
        </Group>
      </Group>
    </Group>
    <Group id="sweep">
      <Group id="sweep-look">
        <Group id="sweep-frame">
          <ShowcaseSweepWorld
            id="sweep-world"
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
            start={17.3}
          />
        </Group>
      </Group>
    </Group>
    <Group id="halftone">
      <Group id="halftone-look">
        <Group id="halftone-frame">
          <ShowcaseHalftoneWorld
            id="halftone-world"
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
            start={21.9}
          />
        </Group>
      </Group>
    </Group>
    <Group id="film">
      <Group id="film-look">
        <Group id="film-frame">
          <ShowcaseFilmWorld
            id="film-world"
            duration={4.6}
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
              { at: 4.566667, value: 1 },
            ]}
            start={26.5}
          />
        </Group>
      </Group>
    </Group>
  </Composition>
);
