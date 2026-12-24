import Cookie9 from '@moga/m3e/cookie-9.tsx';
import Sunny from '@moga/m3e/sunny.tsx';
import Flower from '@moga/m3e/flower.tsx';
import SoftBurst from '@moga/m3e/soft-burst.tsx';
import Clover8 from '@moga/m3e/clover-8.tsx';
import Gem from '@moga/m3e/gem.tsx';

export default () => (
  <Group id="root">
    <Group id="cookie-9-soft-burst@375">
      <Morph
        id="shape"
        duration={0.8333}
        fill="#4e5e8c"
        progress={[
          { at: 0, value: 0 },
          { at: 0.6, value: 0 },
          { at: 0.633333, value: 0.1487 },
          { at: 0.666667, value: 0.4171 },
          { at: 0.7, value: 0.6598 },
          { at: 0.733333, value: 0.8319 },
          { at: 0.766667, value: 0.9354 },
          { at: 0.8, value: 0.9883 },
        ]}
        rotate={[
          { at: 0, value: 0 },
          { at: 0.6, value: 0 },
          { at: 0.633333, value: 13.38 },
          { at: 0.666667, value: 37.54 },
          { at: 0.7, value: 59.38 },
          { at: 0.733333, value: 74.87 },
          { at: 0.766667, value: 84.18 },
          { at: 0.8, value: 88.95 },
        ]}
        scale={[
          { at: 0, value: 0 },
          { at: 0.366667, value: 0 },
          { at: 0.4, value: 0.5352 },
          { at: 0.433333, value: 1.5016 },
          { at: 0.466667, value: 2.3754 },
          { at: 0.5, value: 2.9949 },
          { at: 0.533333, value: 3.3674 },
          { at: 0.566667, value: 3.558 },
          { at: 0.6, value: 3.6361 },
          { at: 0.633333, value: 3.6546 },
          { at: 0.666667, value: 3.6472 },
          { at: 0.7, value: 3.6327 },
          { at: 0.733333, value: 3.6192 },
          { at: 0.766667, value: 3.6096 },
          { at: 0.8, value: 3.6038 },
        ]}
      >
        <Cookie9 id="from" />
        <SoftBurst id="to" />
      </Morph>
    </Group>
    <Group id="soft-burst-clover-8@400">
      <Morph
        id="shape"
        duration={0.2667}
        fill="#4e5e8c"
        progress={[
          { at: 0.000033, value: 0.01 },
          { at: 0.033367, value: 0.0152 },
          { at: 0.1667, value: 0.0027 },
          { at: 0.233367, value: 0.0002 },
        ]}
        rotate={[
          { at: 0.000033, value: 90.9 },
          { at: 0.033367, value: 91.36 },
          { at: 0.0667, value: 91.18 },
          { at: 0.133367, value: 90.48 },
          { at: 0.1667, value: 90.24 },
          { at: 0.233367, value: 90.02 },
        ]}
        scale={[
          { at: 0.000033, value: 3.6007 },
          { at: 0.0667, value: 3.5992 },
          { at: 0.233367, value: 3.5999 },
        ]}
        start={0.8333}
      >
        <SoftBurst id="from" start={-0.8333} />
        <Clover8 id="to" start={-0.8333} />
      </Morph>
    </Group>
    <Group id="cookie-9-soft-burst@408">
      <Morph id="shape" duration={0.1} fill="#4e5e8c" progress={0.9999} rotate={89.99} scale={3.6} start={1.1}>
        <Cookie9 id="from" start={-1.1} />
        <SoftBurst id="to" start={-1.1} />
      </Morph>
    </Group>
    <Group id="soft-burst-clover-8@411">
      <Morph
        id="shape"
        duration={0.2}
        fill="#4e5e8c"
        progress={[
          { at: 0, value: 0.1487 },
          { at: 0.033333, value: 0.4171 },
          { at: 0.066667, value: 0.6598 },
          { at: 0.1, value: 0.8319 },
          { at: 0.133333, value: 0.9354 },
          { at: 0.166667, value: 0.9883 },
        ]}
        rotate={[
          { at: 0, value: 103.38 },
          { at: 0.033333, value: 127.54 },
          { at: 0.066667, value: 149.38 },
          { at: 0.1, value: 164.87 },
          { at: 0.133333, value: 174.18 },
          { at: 0.166667, value: 178.95 },
        ]}
        scale={3.6}
        start={1.2}
      >
        <SoftBurst id="from" start={-1.2} />
        <Clover8 id="to" start={-1.2} />
      </Morph>
    </Group>
    <Group id="clover-8-flower@417">
      <Morph
        id="shape"
        duration={0.2667}
        fill="#4e5e8c"
        progress={[
          { at: 0, value: 0.01 },
          { at: 0.033333, value: 0.0152 },
          { at: 0.166667, value: 0.0027 },
          { at: 0.233333, value: 0.0002 },
        ]}
        rotate={[
          { at: 0, value: 180.9 },
          { at: 0.033333, value: 181.36 },
          { at: 0.066667, value: 181.18 },
          { at: 0.133333, value: 180.48 },
          { at: 0.166667, value: 180.24 },
          { at: 0.233333, value: 180.02 },
        ]}
        scale={3.6}
        start={1.4}
      >
        <Clover8 id="from" start={-1.4} />
        <Flower id="to" start={-1.4} />
      </Morph>
    </Group>
    <Group id="soft-burst-clover-8@425">
      <Morph id="shape" duration={0.0667} fill="#4e5e8c" progress={0.9999} rotate={179.99} scale={3.6} start={1.6667}>
        <SoftBurst id="from" start={-1.6667} />
        <Clover8 id="to" start={-1.6667} />
      </Morph>
    </Group>
    <Group id="clover-8-flower@427">
      <Morph
        id="shape"
        duration={0.2}
        fill="#4e5e8c"
        progress={[
          { at: 0.000033, value: 0.1487 },
          { at: 0.033367, value: 0.4171 },
          { at: 0.0667, value: 0.6598 },
          { at: 0.100033, value: 0.8319 },
          { at: 0.133367, value: 0.9354 },
          { at: 0.1667, value: 0.9883 },
        ]}
        rotate={[
          { at: 0.000033, value: 193.38 },
          { at: 0.033367, value: 217.54 },
          { at: 0.0667, value: 239.38 },
          { at: 0.100033, value: 254.87 },
          { at: 0.133367, value: 264.18 },
          { at: 0.1667, value: 268.95 },
        ]}
        scale={3.6}
        start={1.7333}
      >
        <Clover8 id="from" start={-1.7333} />
        <Flower id="to" start={-1.7333} />
      </Morph>
    </Group>
    <Group id="flower-gem@433">
      <Morph
        id="shape"
        duration={0.2667}
        fill="#4e5e8c"
        progress={[
          { at: 0.000033, value: 0.01 },
          { at: 0.033367, value: 0.0152 },
          { at: 0.1667, value: 0.0027 },
          { at: 0.233367, value: 0.0002 },
        ]}
        rotate={[
          { at: 0.000033, value: 270.9 },
          { at: 0.033367, value: 271.36 },
          { at: 0.0667, value: 271.18 },
          { at: 0.133367, value: 270.48 },
          { at: 0.1667, value: 270.24 },
          { at: 0.233367, value: 270.02 },
        ]}
        scale={3.6}
        start={1.9333}
      >
        <Flower id="from" start={-1.9333} />
        <Gem id="to" start={-1.9333} />
      </Morph>
    </Group>
    <Group id="clover-8-flower@441">
      <Morph id="shape" duration={0.0667} fill="#4e5e8c" progress={0.9999} rotate={269.99} scale={3.6} start={2.2}>
        <Clover8 id="from" start={-2.2} />
        <Flower id="to" start={-2.2} />
      </Morph>
    </Group>
    <Group id="flower-gem@443">
      <Morph
        id="shape"
        duration={0.2333}
        fill="#4e5e8c"
        progress={[
          { at: -0.000033, value: 0 },
          { at: 0.0333, value: 0.1487 },
          { at: 0.066633, value: 0.4171 },
          { at: 0.099967, value: 0.6598 },
          { at: 0.1333, value: 0.8319 },
          { at: 0.166633, value: 0.9354 },
          { at: 0.199967, value: 0.9883 },
        ]}
        rotate={[
          { at: -0.000033, value: 270 },
          { at: 0.0333, value: 283.38 },
          { at: 0.066633, value: 307.54 },
          { at: 0.099967, value: 329.38 },
          { at: 0.1333, value: 344.87 },
          { at: 0.166633, value: 354.18 },
          { at: 0.199967, value: 358.95 },
        ]}
        scale={3.6}
        start={2.2667}
      >
        <Flower id="from" start={-2.2667} />
        <Gem id="to" start={-2.2667} />
      </Morph>
    </Group>
    <Group id="gem-sunny@450">
      <Morph
        id="shape"
        duration={0.2667}
        fill="#4e5e8c"
        progress={[
          { at: 0, value: 0.01 },
          { at: 0.033333, value: 0.0152 },
          { at: 0.166667, value: 0.0027 },
          { at: 0.233333, value: 0.0002 },
        ]}
        rotate={[
          { at: 0, value: 360.9 },
          { at: 0.033333, value: 361.36 },
          { at: 0.066667, value: 361.18 },
          { at: 0.133333, value: 360.48 },
          { at: 0.166667, value: 360.24 },
          { at: 0.233333, value: 360.02 },
        ]}
        scale={3.6}
        start={2.5}
      >
        <Gem id="from" start={-2.5} />
        <Sunny id="to" start={-2.5} />
      </Morph>
    </Group>
    <Group id="flower-gem@458">
      <Morph id="shape" duration={0.0333} fill="#4e5e8c" progress={0.9999} rotate={359.99} scale={3.6} start={2.7667}>
        <Flower id="from" start={-2.7667} />
        <Gem id="to" start={-2.7667} />
      </Morph>
    </Group>
    <Group id="gem-sunny@459">
      <Morph
        id="shape"
        duration={1.7}
        fill="#4e5e8c"
        progress={[
          { at: 0, value: 0 },
          { at: 0.033333, value: 0.1487 },
          { at: 0.066667, value: 0.4171 },
          { at: 0.1, value: 0.6598 },
          { at: 0.133333, value: 0.8319 },
          { at: 0.166667, value: 0.9354 },
          { at: 0.2, value: 0.9883 },
          { at: 0.233333, value: 1.01 },
          { at: 0.266667, value: 1.0152 },
          { at: 0.4, value: 1.0027 },
          { at: 0.466667, value: 1.0002 },
          { at: 1.3, value: 1 },
          { at: 1.666667, value: 1 },
        ]}
        rotate={[
          { at: 0, value: 360 },
          { at: 0.033333, value: 373.38 },
          { at: 0.066667, value: 397.54 },
          { at: 0.1, value: 419.38 },
          { at: 0.133333, value: 434.87 },
          { at: 0.166667, value: 444.18 },
          { at: 0.2, value: 448.95 },
          { at: 0.233333, value: 450.9 },
          { at: 0.266667, value: 451.36 },
          { at: 0.3, value: 451.18 },
          { at: 0.366667, value: 450.48 },
          { at: 0.4, value: 450.24 },
          { at: 0.433333, value: 450.09 },
          { at: 0.5, value: 449.99 },
          { at: 1.566667, value: 450 },
          { at: 1.666667, value: 450 },
        ]}
        scale={3.6}
        start={2.8}
      >
        <Gem id="from" start={-2.8} />
        <Sunny id="to" start={-2.8} />
      </Morph>
    </Group>
  </Group>
);
