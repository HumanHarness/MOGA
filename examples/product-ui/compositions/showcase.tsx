import ShowcaseLaptop3dLook from './showcase/laptop3d-look.tsx';
import ShowcasePhone3dLook from './showcase/phone3d-look.tsx';
import ShowcasePhone2dLook from './showcase/phone2d-look.tsx';
import ShowcaseLaptop2dLook from './showcase/laptop2d-look.tsx';
import ShowcaseBrowserLook from './showcase/browser-look.tsx';

export const meta = { title: 'Product UI' };

export default (
  <Composition id="showcase" background="{md.sys.color.surface}" duration={34} fps={60} height={1080} seed="classic-blue" variant="tonal-spot" width={1920}>
    <Group id="laptop3d">
      <ShowcaseLaptop3dLook id="laptop3d-look" duration={6.7} x={960} y={540} />
    </Group>
    <Group id="phone3d">
      <ShowcasePhone3dLook
        id="phone3d-look"
        duration={8.7}
        opacity={[
          { at: 0, value: 1 },
          { at: 8, value: 1 },
          { at: 8.116667, value: 0.9954 },
          { at: 8.166667, value: 0.9865 },
          { at: 8.2, value: 0.9767 },
          { at: 8.25, value: 0.9544 },
          { at: 8.283333, value: 0.9337 },
          { at: 8.316667, value: 0.9074 },
          { at: 8.366667, value: 0.858 },
          { at: 8.4, value: 0.8287 },
          { at: 8.433333, value: 0.8053 },
          { at: 8.466667, value: 0.787 },
          { at: 8.516667, value: 0.768 },
          { at: 8.566667, value: 0.7569 },
          { at: 8.616667, value: 0.7517 },
          { at: 8.683333, value: 0.75 },
        ]}
        start={6}
        x={960}
        y={540}
      />
    </Group>
    <Group id="phone2d">
      <ShowcasePhone2dLook id="phone2d-look" duration={6.7} start={14} x={960} y={540} />
    </Group>
    <Group id="laptop2d">
      <ShowcaseLaptop2dLook id="laptop2d-look" duration={6.7} start={20} x={960} y={540} />
    </Group>
    <Group id="browser">
      <ShowcaseBrowserLook id="browser-look" duration={8} start={26} x={960} y={540} />
    </Group>
  </Composition>
);
