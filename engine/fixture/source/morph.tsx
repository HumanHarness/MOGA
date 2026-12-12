// Morph is a path operation, not a shape: any outlines turn into one another, in order, as `progress` runs from 0 to
// n − 1. The outlines can be the standard path makers, SVG path data, or components (here the M3 library's shapes).
import Cookie6 from '../../library/m3e/cookie-6.tsx';
import Clover4 from '../../library/m3e/clover-4.tsx';
import Heart from '../../library/m3e/heart.tsx';

export default (
  <Composition id="morph" width={1280} height={720} fps={30} duration={4} background="#fffbea">
    <Morph
      id="library"
      x={240}
      y={260}
      fill="#6750a4"
      rotate={(t) => t * 30}
      progress={[
        { at: 0.5, value: 0 },
        { at: 1.5, value: 1, spring: { bounce: 0.3, duration: 0.9 } },
        { at: 2.5, value: 1 },
        { at: 3.5, value: 2, ease: 'inOut' },
      ]}
    >
      <Cookie6 id="cookie" size={260} />
      <Clover4 id="clover" size={260} />
      <Heart id="heart" size={260} />
    </Morph>
    <Morph id="basics" x={640} y={260} fill="#e8453c" stroke="#5b1a14" strokeWidth={6} progress={(t) => clamp(t - 0.5, 0, 2)}>
      <Rect id="square" w={220} h={220} radius={24} />
      <Star id="star" points={5} radius={140} inner={0.45} />
      <Ellipse id="disc" w={240} h={160} />
    </Morph>
    <Morph id="split" x={1040} y={260} fill="#34a853" progress={(t) => 0.5 - 0.5 * cos(t * 1.6)}>
      <Path id="drop" d="M0 -120 C60 -40 100 0 100 40 A100 100 0 0 1 -100 40 C-100 0 -60 -40 0 -120 Z" />
      <Group id="pair">
        <Ellipse id="left" x={-60} w={110} h={110} />
        <Ellipse id="right" x={60} w={110} h={110} />
      </Group>
    </Morph>
    <Morph id="line" x={640} y={580} stroke="#4285f4" strokeWidth={8} trimEnd={(t) => 0.25 + 0.75 * clamp(t / 2, 0, 1)} progress={(t) => clamp(t - 1, 0, 1)}>
      <Rect id="bar" w={900} h={60} radius={30} />
      <Path id="wave" d="M-450 0 C-300 -120 -150 120 0 0 S300 -120 450 0 L450 40 C300 160 150 -80 0 40 S-300 160 -450 40 Z" />
    </Morph>
  </Composition>
);
