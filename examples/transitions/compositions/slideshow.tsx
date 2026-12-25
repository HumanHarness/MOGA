import SlideshowShot0Look from './slideshow/shot0-look.tsx';
import SlideshowShot1Look from './slideshow/shot1-look.tsx';
import SlideshowShot2 from './slideshow/shot2.tsx';
import SlideshowShot3Look from './slideshow/shot3-look.tsx';
import SlideshowShot4Look from './slideshow/shot4-look.tsx';
import SlideshowShot5Look from './slideshow/shot5-look.tsx';
import SlideshowShot6Look from './slideshow/shot6-look.tsx';
import SlideshowShot7Look from './slideshow/shot7-look.tsx';
import SlideshowShot8Look from './slideshow/shot8-look.tsx';
import SlideshowShot9Look from './slideshow/shot9-look.tsx';

export const meta = { title: 'Slide-show transitions' };

export default (
  <Composition
    id="slideshow"
    background="{md.sys.color.inverse-surface}"
    duration={24}
    fps={60}
    height={1080}
    seed="classic-blue"
    variant="tonal-spot"
    width={1920}
  >
    <Group id="shot0">
      <SlideshowShot0Look id="shot0-look" duration={3.1} x={960} y={540} />
    </Group>
    <Group id="shot1">
      <SlideshowShot1Look
        id="shot1-look"
        duration={3.1}
        opacity={[
          { at: 0, value: 1 },
          { at: 2.4, value: 1 },
          { at: 2.516667, value: 0.9954 },
          { at: 2.566667, value: 0.9865 },
          { at: 2.6, value: 0.9767 },
          { at: 2.65, value: 0.9544 },
          { at: 2.683333, value: 0.9337 },
          { at: 2.716667, value: 0.9074 },
          { at: 2.766667, value: 0.858 },
          { at: 2.8, value: 0.8287 },
          { at: 2.833333, value: 0.8053 },
          { at: 2.866667, value: 0.787 },
          { at: 2.916667, value: 0.768 },
          { at: 2.966667, value: 0.7569 },
          { at: 3.016667, value: 0.7517 },
          { at: 3.083333, value: 0.75 },
        ]}
        start={2.4}
        x={960}
        y={540}
      />
    </Group>
    <SlideshowShot2 id="shot2" duration={3.1} start={4.8} z={1} />
    <Group id="shot3">
      <SlideshowShot3Look
        id="shot3-look"
        duration={3.3}
        opacity={[
          { at: 0, value: 1 },
          { at: 2.95, value: 1 },
          { at: 2.966667, value: 0 },
          { at: 3.283333, value: 0 },
        ]}
        originZ={-960}
        perspective={3072}
        rotateY={[
          { at: 0, value: 0 },
          { at: 2.416667, value: 0 },
          { at: 2.483333, value: -0.053 },
          { at: 2.516667, value: -0.203 },
          { at: 2.55, value: -0.556 },
          { at: 2.566667, value: -0.847 },
          { at: 2.583333, value: -1.24 },
          { at: 2.6, value: -1.756 },
          { at: 2.616667, value: -2.418 },
          { at: 2.633333, value: -3.253 },
          { at: 2.65, value: -4.287 },
          { at: 2.666667, value: -5.549 },
          { at: 2.683333, value: -7.072 },
          { at: 2.7, value: -8.889 },
          { at: 2.716667, value: -11.04 },
          { at: 2.733333, value: -13.55 },
          { at: 2.75, value: -16.47 },
          { at: 2.766667, value: -19.84 },
          { at: 2.783333, value: -23.7 },
          { at: 2.8, value: -28.09 },
          { at: 2.816667, value: -33.08 },
          { at: 2.833333, value: -38.7 },
          { at: 2.866667, value: -51.3 },
          { at: 2.883333, value: -56.92 },
          { at: 2.9, value: -61.91 },
          { at: 2.916667, value: -66.3 },
          { at: 2.933333, value: -70.16 },
          { at: 2.95, value: -73.53 },
          { at: 2.966667, value: -76.45 },
          { at: 2.983333, value: -78.97 },
          { at: 3, value: -81.11 },
          { at: 3.016667, value: -82.93 },
          { at: 3.033333, value: -84.45 },
          { at: 3.05, value: -85.71 },
          { at: 3.066667, value: -86.75 },
          { at: 3.083333, value: -87.58 },
          { at: 3.1, value: -88.24 },
          { at: 3.116667, value: -88.76 },
          { at: 3.133333, value: -89.15 },
          { at: 3.166667, value: -89.65 },
          { at: 3.216667, value: -89.95 },
          { at: 3.283333, value: -90 },
        ]}
        scale={[
          { at: 0, value: 1 },
          { at: 2.45, value: 1 },
          { at: 2.516667, value: 0.999 },
          { at: 2.566667, value: 0.9959 },
          { at: 2.6, value: 0.9914 },
          { at: 2.616667, value: 0.9882 },
          { at: 2.65, value: 0.9791 },
          { at: 2.666667, value: 0.9731 },
          { at: 2.683333, value: 0.9658 },
          { at: 2.7, value: 0.9573 },
          { at: 2.716667, value: 0.9474 },
          { at: 2.733333, value: 0.9362 },
          { at: 2.75, value: 0.9239 },
          { at: 2.8, value: 0.8837 },
          { at: 2.816667, value: 0.872 },
          { at: 2.833333, value: 0.8634 },
          { at: 2.85, value: 0.86 },
          { at: 2.866667, value: 0.8634 },
          { at: 2.883333, value: 0.872 },
          { at: 2.9, value: 0.8837 },
          { at: 2.95, value: 0.9239 },
          { at: 2.966667, value: 0.9362 },
          { at: 2.983333, value: 0.9474 },
          { at: 3, value: 0.9573 },
          { at: 3.016667, value: 0.9658 },
          { at: 3.033333, value: 0.9731 },
          { at: 3.05, value: 0.9791 },
          { at: 3.083333, value: 0.9882 },
          { at: 3.1, value: 0.9914 },
          { at: 3.133333, value: 0.9959 },
          { at: 3.183333, value: 0.999 },
          { at: 3.25, value: 1 },
          { at: 3.283333, value: 1 },
        ]}
        start={7.2}
        x={960}
        y={540}
      />
    </Group>
    <Group id="shot4">
      <SlideshowShot4Look
        id="shot4-look"
        duration={3.3}
        opacity={[
          { at: 0, value: 0 },
          { at: 0.333333, value: 0 },
          { at: 0.35, value: 1 },
          { at: 2.85, value: 1 },
          { at: 2.866667, value: 0 },
          { at: 3.283333, value: 0 },
        ]}
        originZ={[
          { at: 0, value: -960 },
          { at: 2.383333, value: -960 },
          { at: 2.4, value: 0 },
          { at: 3.283333, value: 0 },
        ]}
        perspective={[
          { at: 0, value: 3072 },
          { at: 2.383333, value: 3072 },
          { at: 2.4, value: 2688 },
          { at: 3.283333, value: 2688 },
        ]}
        rotateY={[
          { at: 0, value: 90 },
          { at: 0.016667, value: 90 },
          { at: 0.083333, value: 89.95 },
          { at: 0.133333, value: 89.65 },
          { at: 0.166667, value: 89.15 },
          { at: 0.183333, value: 88.76 },
          { at: 0.2, value: 88.24 },
          { at: 0.216667, value: 87.58 },
          { at: 0.233333, value: 86.75 },
          { at: 0.25, value: 85.71 },
          { at: 0.266667, value: 84.45 },
          { at: 0.283333, value: 82.93 },
          { at: 0.3, value: 81.11 },
          { at: 0.316667, value: 78.97 },
          { at: 0.333333, value: 76.45 },
          { at: 0.35, value: 73.53 },
          { at: 0.366667, value: 70.16 },
          { at: 0.383333, value: 66.3 },
          { at: 0.4, value: 61.91 },
          { at: 0.416667, value: 56.92 },
          { at: 0.433333, value: 51.3 },
          { at: 0.466667, value: 38.7 },
          { at: 0.483333, value: 33.08 },
          { at: 0.5, value: 28.09 },
          { at: 0.516667, value: 23.7 },
          { at: 0.533333, value: 19.84 },
          { at: 0.55, value: 16.47 },
          { at: 0.566667, value: 13.55 },
          { at: 0.583333, value: 11.04 },
          { at: 0.6, value: 8.889 },
          { at: 0.616667, value: 7.072 },
          { at: 0.633333, value: 5.549 },
          { at: 0.65, value: 4.287 },
          { at: 0.666667, value: 3.253 },
          { at: 0.683333, value: 2.418 },
          { at: 0.7, value: 1.756 },
          { at: 0.716667, value: 1.24 },
          { at: 0.733333, value: 0.847 },
          { at: 0.75, value: 0.556 },
          { at: 0.783333, value: 0.203 },
          { at: 0.816667, value: 0.053 },
          { at: 0.883333, value: 0 },
          { at: 2.416667, value: 0 },
          { at: 2.483333, value: -0.106 },
          { at: 2.516667, value: -0.407 },
          { at: 2.533333, value: -0.694 },
          { at: 2.55, value: -1.111 },
          { at: 2.566667, value: -1.694 },
          { at: 2.583333, value: -2.479 },
          { at: 2.6, value: -3.512 },
          { at: 2.616667, value: -4.837 },
          { at: 2.633333, value: -6.506 },
          { at: 2.65, value: -8.573 },
          { at: 2.666667, value: -11.1 },
          { at: 2.683333, value: -14.14 },
          { at: 2.7, value: -17.78 },
          { at: 2.716667, value: -22.07 },
          { at: 2.733333, value: -27.1 },
          { at: 2.75, value: -32.94 },
          { at: 2.766667, value: -39.67 },
          { at: 2.783333, value: -47.39 },
          { at: 2.8, value: -56.19 },
          { at: 2.816667, value: -66.15 },
          { at: 2.833333, value: -77.39 },
          { at: 2.866667, value: -102.61 },
          { at: 2.883333, value: -113.85 },
          { at: 2.9, value: -123.81 },
          { at: 2.916667, value: -132.61 },
          { at: 2.933333, value: -140.33 },
          { at: 2.95, value: -147.06 },
          { at: 2.966667, value: -152.9 },
          { at: 2.983333, value: -157.93 },
          { at: 3, value: -162.22 },
          { at: 3.016667, value: -165.86 },
          { at: 3.033333, value: -168.9 },
          { at: 3.05, value: -171.43 },
          { at: 3.066667, value: -173.49 },
          { at: 3.083333, value: -175.16 },
          { at: 3.1, value: -176.49 },
          { at: 3.116667, value: -177.52 },
          { at: 3.133333, value: -178.31 },
          { at: 3.15, value: -178.89 },
          { at: 3.166667, value: -179.31 },
          { at: 3.183333, value: -179.59 },
          { at: 3.216667, value: -179.89 },
          { at: 3.283333, value: -180 },
        ]}
        scale={[
          { at: 0, value: 1 },
          { at: 0.05, value: 1 },
          { at: 0.116667, value: 0.999 },
          { at: 0.166667, value: 0.9959 },
          { at: 0.2, value: 0.9914 },
          { at: 0.216667, value: 0.9882 },
          { at: 0.25, value: 0.9791 },
          { at: 0.266667, value: 0.9731 },
          { at: 0.283333, value: 0.9658 },
          { at: 0.3, value: 0.9573 },
          { at: 0.316667, value: 0.9474 },
          { at: 0.333333, value: 0.9362 },
          { at: 0.35, value: 0.9239 },
          { at: 0.4, value: 0.8837 },
          { at: 0.416667, value: 0.872 },
          { at: 0.433333, value: 0.8634 },
          { at: 0.45, value: 0.86 },
          { at: 0.466667, value: 0.8634 },
          { at: 0.483333, value: 0.872 },
          { at: 0.5, value: 0.8837 },
          { at: 0.55, value: 0.9239 },
          { at: 0.566667, value: 0.9362 },
          { at: 0.583333, value: 0.9474 },
          { at: 0.6, value: 0.9573 },
          { at: 0.616667, value: 0.9658 },
          { at: 0.633333, value: 0.9731 },
          { at: 0.65, value: 0.9791 },
          { at: 0.683333, value: 0.9882 },
          { at: 0.7, value: 0.9914 },
          { at: 0.733333, value: 0.9959 },
          { at: 0.783333, value: 0.999 },
          { at: 0.85, value: 1 },
          { at: 2.45, value: 1 },
          { at: 2.516667, value: 0.9986 },
          { at: 2.55, value: 0.9961 },
          { at: 2.566667, value: 0.9941 },
          { at: 2.6, value: 0.9877 },
          { at: 2.616667, value: 0.9831 },
          { at: 2.633333, value: 0.9773 },
          { at: 2.65, value: 0.9702 },
          { at: 2.666667, value: 0.9615 },
          { at: 2.683333, value: 0.9511 },
          { at: 2.7, value: 0.9389 },
          { at: 2.716667, value: 0.9249 },
          { at: 2.733333, value: 0.9089 },
          { at: 2.75, value: 0.8913 },
          { at: 2.8, value: 0.8338 },
          { at: 2.816667, value: 0.8171 },
          { at: 2.833333, value: 0.8048 },
          { at: 2.85, value: 0.8 },
          { at: 2.866667, value: 0.8048 },
          { at: 2.883333, value: 0.8171 },
          { at: 2.9, value: 0.8338 },
          { at: 2.95, value: 0.8913 },
          { at: 2.966667, value: 0.9089 },
          { at: 2.983333, value: 0.9249 },
          { at: 3, value: 0.9389 },
          { at: 3.016667, value: 0.9511 },
          { at: 3.033333, value: 0.9615 },
          { at: 3.05, value: 0.9702 },
          { at: 3.066667, value: 0.9773 },
          { at: 3.083333, value: 0.9831 },
          { at: 3.1, value: 0.9877 },
          { at: 3.133333, value: 0.9941 },
          { at: 3.183333, value: 0.9986 },
          { at: 3.25, value: 1 },
          { at: 3.283333, value: 1 },
        ]}
        start={9.6}
        x={960}
        y={540}
      />
    </Group>
    <Group id="shot5">
      <SlideshowShot5Look
        id="shot5-look"
        duration={3}
        opacity={[
          { at: 0, value: 0 },
          { at: 0.433333, value: 0 },
          { at: 0.45, value: 1 },
          { at: 2.983333, value: 1 },
        ]}
        perspective={2688}
        rotateY={[
          { at: 0, value: 180 },
          { at: 0.016667, value: 180 },
          { at: 0.083333, value: 179.89 },
          { at: 0.116667, value: 179.59 },
          { at: 0.133333, value: 179.31 },
          { at: 0.15, value: 178.89 },
          { at: 0.166667, value: 178.31 },
          { at: 0.183333, value: 177.52 },
          { at: 0.2, value: 176.49 },
          { at: 0.216667, value: 175.16 },
          { at: 0.233333, value: 173.49 },
          { at: 0.25, value: 171.43 },
          { at: 0.266667, value: 168.9 },
          { at: 0.283333, value: 165.86 },
          { at: 0.3, value: 162.22 },
          { at: 0.316667, value: 157.93 },
          { at: 0.333333, value: 152.9 },
          { at: 0.35, value: 147.06 },
          { at: 0.366667, value: 140.33 },
          { at: 0.383333, value: 132.61 },
          { at: 0.4, value: 123.81 },
          { at: 0.416667, value: 113.85 },
          { at: 0.433333, value: 102.61 },
          { at: 0.466667, value: 77.39 },
          { at: 0.483333, value: 66.15 },
          { at: 0.5, value: 56.19 },
          { at: 0.516667, value: 47.39 },
          { at: 0.533333, value: 39.67 },
          { at: 0.55, value: 32.94 },
          { at: 0.566667, value: 27.1 },
          { at: 0.583333, value: 22.07 },
          { at: 0.6, value: 17.78 },
          { at: 0.616667, value: 14.14 },
          { at: 0.633333, value: 11.1 },
          { at: 0.65, value: 8.573 },
          { at: 0.666667, value: 6.506 },
          { at: 0.683333, value: 4.837 },
          { at: 0.7, value: 3.512 },
          { at: 0.716667, value: 2.479 },
          { at: 0.733333, value: 1.694 },
          { at: 0.75, value: 1.111 },
          { at: 0.766667, value: 0.694 },
          { at: 0.783333, value: 0.407 },
          { at: 0.816667, value: 0.106 },
          { at: 0.883333, value: 0 },
          { at: 2.983333, value: 0 },
        ]}
        scale={[
          { at: 0, value: 1 },
          { at: 0.05, value: 1 },
          { at: 0.116667, value: 0.9986 },
          { at: 0.15, value: 0.9961 },
          { at: 0.166667, value: 0.9941 },
          { at: 0.2, value: 0.9877 },
          { at: 0.216667, value: 0.9831 },
          { at: 0.233333, value: 0.9773 },
          { at: 0.25, value: 0.9702 },
          { at: 0.266667, value: 0.9615 },
          { at: 0.283333, value: 0.9511 },
          { at: 0.3, value: 0.9389 },
          { at: 0.316667, value: 0.9249 },
          { at: 0.333333, value: 0.9089 },
          { at: 0.35, value: 0.8913 },
          { at: 0.4, value: 0.8338 },
          { at: 0.416667, value: 0.8171 },
          { at: 0.433333, value: 0.8048 },
          { at: 0.45, value: 0.8 },
          { at: 0.466667, value: 0.8048 },
          { at: 0.483333, value: 0.8171 },
          { at: 0.5, value: 0.8338 },
          { at: 0.55, value: 0.8913 },
          { at: 0.566667, value: 0.9089 },
          { at: 0.583333, value: 0.9249 },
          { at: 0.6, value: 0.9389 },
          { at: 0.616667, value: 0.9511 },
          { at: 0.633333, value: 0.9615 },
          { at: 0.65, value: 0.9702 },
          { at: 0.666667, value: 0.9773 },
          { at: 0.683333, value: 0.9831 },
          { at: 0.7, value: 0.9877 },
          { at: 0.733333, value: 0.9941 },
          { at: 0.783333, value: 0.9986 },
          { at: 0.85, value: 1 },
          { at: 2.983333, value: 1 },
        ]}
        start={12}
        x={960}
        y={540}
      />
    </Group>
    <Group id="shot6">
      <Group id="shot6-shown">
        <Rect
          id="split"
          duration={3.2}
          fill="#000"
          h={1080}
          off={true}
          start={14.4}
          w={[
            { at: 0, value: 0 },
            { at: 0.016667, value: 0.165 },
            { at: 0.033333, value: 1.3196 },
            { at: 0.05, value: 4.4537 },
            { at: 0.066667, value: 10.56 },
            { at: 0.083333, value: 20.62 },
            { at: 0.1, value: 35.63 },
            { at: 0.116667, value: 56.58 },
            { at: 0.133333, value: 84.46 },
            { at: 0.15, value: 120.25 },
            { at: 0.166667, value: 164.95 },
            { at: 0.183333, value: 219.55 },
            { at: 0.2, value: 285.04 },
            { at: 0.216667, value: 362.4 },
            { at: 0.233333, value: 452.63 },
            { at: 0.25, value: 556.71 },
            { at: 0.266667, value: 675.64 },
            { at: 0.283333, value: 810.41 },
            { at: 0.316667, value: 1113.59 },
            { at: 0.333333, value: 1248.36 },
            { at: 0.35, value: 1367.29 },
            { at: 0.366667, value: 1471.37 },
            { at: 0.383333, value: 1561.6 },
            { at: 0.4, value: 1638.96 },
            { at: 0.416667, value: 1704.45 },
            { at: 0.433333, value: 1759.05 },
            { at: 0.45, value: 1803.75 },
            { at: 0.466667, value: 1839.54 },
            { at: 0.483333, value: 1867.42 },
            { at: 0.5, value: 1888.37 },
            { at: 0.516667, value: 1903.38 },
            { at: 0.533333, value: 1913.44 },
            { at: 0.55, value: 1919.55 },
            { at: 0.566667, value: 1922.68 },
            { at: 0.583333, value: 1923.84 },
            { at: 0.6, value: 1924 },
            { at: 3.183333, value: 1924 },
          ]}
          x={960}
          y={540}
        />
        <SlideshowShot6Look id="shot6-look" duration={3.2} matte={ref('split')} start={14.4} x={960} y={540} />
      </Group>
    </Group>
    <Group id="shot7">
      <Group id="shot7-shown">
        <Path
          id="hand"
          d="M 960 -11.73 A 551.73 551.73 0 1 1 960 1091.73 A 551.73 551.73 0 1 1 960 -11.73"
          duration={3}
          lineCap="butt"
          off={true}
          start={16.8}
          stroke="#000"
          strokeWidth={1103.45}
          trimEnd={[
            { at: 0, value: 0 },
            { at: 0.05, value: 0.0017 },
            { at: 0.083333, value: 0.008 },
            { at: 0.1, value: 0.0139 },
            { at: 0.116667, value: 0.022 },
            { at: 0.133333, value: 0.0326 },
            { at: 0.15, value: 0.046 },
            { at: 0.166667, value: 0.0621 },
            { at: 0.2, value: 0.101 },
            { at: 0.25, value: 0.1659 },
            { at: 0.316667, value: 0.2489 },
            { at: 0.333333, value: 0.2724 },
            { at: 0.35, value: 0.3011 },
            { at: 0.366667, value: 0.3405 },
            { at: 0.383333, value: 0.4025 },
            { at: 0.416667, value: 0.5975 },
            { at: 0.433333, value: 0.6595 },
            { at: 0.45, value: 0.6989 },
            { at: 0.466667, value: 0.7276 },
            { at: 0.483333, value: 0.7511 },
            { at: 0.55, value: 0.8341 },
            { at: 0.6, value: 0.899 },
            { at: 0.633333, value: 0.9379 },
            { at: 0.65, value: 0.954 },
            { at: 0.666667, value: 0.9674 },
            { at: 0.683333, value: 0.978 },
            { at: 0.7, value: 0.9861 },
            { at: 0.733333, value: 0.9959 },
            { at: 0.766667, value: 0.9995 },
            { at: 0.8, value: 1 },
            { at: 2.983333, value: 1 },
          ]}
        />
        <SlideshowShot7Look id="shot7-look" duration={3} matte={ref('hand')} start={16.8} x={960} y={540} />
      </Group>
    </Group>
    <Group id="shot8">
      <Group id="shot8-shown">
        <Rect
          id="wipe"
          duration={3.2}
          fill="linear-gradient(90deg, #000 90.909%, transparent)"
          h={1080}
          off={true}
          start={19.2}
          w={2112}
          x={[
            { at: 0, value: -1056 },
            { at: 0.016667, value: -1055.82 },
            { at: 0.033333, value: -1054.55 },
            { at: 0.05, value: -1051.11 },
            { at: 0.066667, value: -1044.41 },
            { at: 0.083333, value: -1033.37 },
            { at: 0.1, value: -1016.89 },
            { at: 0.116667, value: -993.89 },
            { at: 0.133333, value: -963.29 },
            { at: 0.15, value: -924 },
            { at: 0.166667, value: -874.93 },
            { at: 0.183333, value: -815 },
            { at: 0.2, value: -743.11 },
            { at: 0.216667, value: -658.19 },
            { at: 0.233333, value: -559.14 },
            { at: 0.25, value: -444.89 },
            { at: 0.266667, value: -314.34 },
            { at: 0.283333, value: -166.4 },
            { at: 0.316667, value: 166.4 },
            { at: 0.333333, value: 314.34 },
            { at: 0.35, value: 444.89 },
            { at: 0.366667, value: 559.14 },
            { at: 0.383333, value: 658.19 },
            { at: 0.4, value: 743.11 },
            { at: 0.416667, value: 815 },
            { at: 0.433333, value: 874.93 },
            { at: 0.45, value: 924 },
            { at: 0.466667, value: 963.29 },
            { at: 0.483333, value: 993.89 },
            { at: 0.5, value: 1016.89 },
            { at: 0.516667, value: 1033.37 },
            { at: 0.533333, value: 1044.41 },
            { at: 0.55, value: 1051.11 },
            { at: 0.566667, value: 1054.55 },
            { at: 0.583333, value: 1055.82 },
            { at: 0.6, value: 1056 },
            { at: 3.183333, value: 1056 },
          ]}
          y={540}
        />
        <SlideshowShot8Look
          id="shot8-look"
          blur={[
            { at: 0, value: 0 },
            { at: 2.4, value: 0 },
            { at: 2.45, value: 0.0937 },
            { at: 2.5, value: 0.375 },
            { at: 2.533333, value: 0.6667 },
            { at: 2.583333, value: 1.2604 },
            { at: 2.633333, value: 2.0417 },
            { at: 2.683333, value: 3.0104 },
            { at: 2.733333, value: 4.1667 },
            { at: 2.783333, value: 5.5104 },
            { at: 2.833333, value: 7.0417 },
            { at: 2.883333, value: 8.7604 },
            { at: 2.933333, value: 10.67 },
            { at: 2.983333, value: 12.76 },
            { at: 3.033333, value: 15.04 },
            { at: 3.083333, value: 17.51 },
            { at: 3.133333, value: 20.17 },
            { at: 3.183333, value: 23.01 },
          ]}
          duration={3.2}
          matte={ref('wipe')}
          opacity={[
            { at: 0, value: 1 },
            { at: 2.866667, value: 1 },
            { at: 2.883333, value: 0.9861 },
            { at: 3.116667, value: 0.0139 },
            { at: 3.133333, value: 0 },
            { at: 3.183333, value: 0 },
          ]}
          scale={[
            { at: 0, value: 1 },
            { at: 2.5, value: 1 },
            { at: 2.55, value: 1.0004 },
            { at: 2.6, value: 1.0023 },
            { at: 2.633333, value: 1.0059 },
            { at: 2.65, value: 1.0089 },
            { at: 2.666667, value: 1.0132 },
            { at: 2.683333, value: 1.0189 },
            { at: 2.7, value: 1.0267 },
            { at: 2.716667, value: 1.0369 },
            { at: 2.733333, value: 1.0502 },
            { at: 2.75, value: 1.0673 },
            { at: 2.766667, value: 1.089 },
            { at: 2.783333, value: 1.1162 },
            { at: 2.8, value: 1.15 },
            { at: 2.85, value: 1.2654 },
            { at: 2.866667, value: 1.303 },
            { at: 2.883333, value: 1.3392 },
            { at: 2.9, value: 1.3736 },
            { at: 2.916667, value: 1.4057 },
            { at: 2.933333, value: 1.4354 },
            { at: 2.95, value: 1.4625 },
            { at: 2.966667, value: 1.4868 },
            { at: 2.983333, value: 1.5084 },
            { at: 3, value: 1.5273 },
            { at: 3.016667, value: 1.5436 },
            { at: 3.033333, value: 1.5574 },
            { at: 3.05, value: 1.5688 },
            { at: 3.066667, value: 1.578 },
            { at: 3.083333, value: 1.5852 },
            { at: 3.1, value: 1.5907 },
            { at: 3.116667, value: 1.5946 },
            { at: 3.133333, value: 1.5972 },
            { at: 3.15, value: 1.5988 },
            { at: 3.183333, value: 1.6 },
          ]}
          start={19.2}
          x={960}
          y={540}
        />
      </Group>
    </Group>
    <Group id="shot9">
      <SlideshowShot9Look
        id="shot9-look"
        blur={[
          { at: 0, value: 24 },
          { at: 0.2, value: 24 },
          { at: 0.25, value: 20.17 },
          { at: 0.283333, value: 17.8 },
          { at: 0.316667, value: 15.57 },
          { at: 0.35, value: 13.5 },
          { at: 0.383333, value: 11.57 },
          { at: 0.416667, value: 9.7963 },
          { at: 0.466667, value: 7.4074 },
          { at: 0.5, value: 6 },
          { at: 0.533333, value: 4.7407 },
          { at: 0.566667, value: 3.6296 },
          { at: 0.616667, value: 2.2407 },
          { at: 0.65, value: 1.5 },
          { at: 0.683333, value: 0.9074 },
          { at: 0.716667, value: 0.463 },
          { at: 0.75, value: 0.1667 },
          { at: 0.8, value: 0 },
          { at: 2.383333, value: 0 },
        ]}
        duration={2.4}
        opacity={[
          { at: 0, value: 0 },
          { at: 0.2, value: 0 },
          { at: 0.366667, value: 0.9259 },
          { at: 0.383333, value: 1 },
          { at: 2.383333, value: 1 },
        ]}
        scale={[
          { at: 0, value: 0.82 },
          { at: 0.216667, value: 0.82 },
          { at: 0.266667, value: 0.821 },
          { at: 0.3, value: 0.8233 },
          { at: 0.316667, value: 0.8253 },
          { at: 0.35, value: 0.8312 },
          { at: 0.366667, value: 0.8354 },
          { at: 0.383333, value: 0.8405 },
          { at: 0.4, value: 0.8467 },
          { at: 0.416667, value: 0.8539 },
          { at: 0.433333, value: 0.8623 },
          { at: 0.45, value: 0.8721 },
          { at: 0.466667, value: 0.8832 },
          { at: 0.483333, value: 0.8958 },
          { at: 0.516667, value: 0.9242 },
          { at: 0.533333, value: 0.9368 },
          { at: 0.55, value: 0.9479 },
          { at: 0.566667, value: 0.9577 },
          { at: 0.583333, value: 0.9661 },
          { at: 0.6, value: 0.9733 },
          { at: 0.616667, value: 0.9795 },
          { at: 0.65, value: 0.9887 },
          { at: 0.683333, value: 0.9947 },
          { at: 0.7, value: 0.9967 },
          { at: 0.733333, value: 0.999 },
          { at: 0.783333, value: 1 },
          { at: 2.383333, value: 1 },
        ]}
        start={21.6}
        x={960}
        y={540}
      />
    </Group>
  </Composition>
);
