import CodeParticlesFrame from './code/particles-frame.tsx';
import CodeDotsFrame from './code/dots-frame.tsx';

export const meta = { title: 'Code layers' };

export default (
  <Composition id="code" background="{md.sys.color.surface}" duration={11} fps={30} height={1080} seed="classic-blue" variant="tonal-spot" width={1920}>
    <Group id="orbit">
      <Group id="orbit-look">
        <Group id="orbit-frame">
          <Rect id="orbit-ground" duration={4.4} fill="#faf8fe" h={1080} w={1920} x={960} y={540} />
          <Group id="orbit-world">
            <Text
              id="orbit-title"
              align="center"
              color="{md.sys.color.on-surface}"
              duration={4.4}
              size={48}
              text="three.js, seek"
              weight={700}
              x={960}
              y={110}
            />
            <Html id="knot" duration={4.4} h={800} src="pages/code-knot/index.html" w={1600} x={960} y={570} />
          </Group>
        </Group>
      </Group>
    </Group>
    <Group id="particles">
      <Group id="particles-look">
        <CodeParticlesFrame
          id="particles-frame"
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
          start={4}
        />
      </Group>
    </Group>
    <Group id="dots">
      <Group id="dots-look">
        <CodeDotsFrame
          id="dots-frame"
          duration={3}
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
            { at: 2.966667, value: 1 },
          ]}
          start={8}
        />
      </Group>
    </Group>
  </Composition>
);
