import FootageShot from '@moga/footage/footage-shot.tsx';

export const meta = { title: 'paper-light' };

export default (
  <Composition id="paper-light" background="#000000" duration={10} fps={30} height={1080} seed="classic-blue" variant="tonal-spot" width={1920}>
    <FootageShot id="shot" duration={10} shot="paper-light" x={960} y={540} />
  </Composition>
);
