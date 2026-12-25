import ShowcasePopEl from './showcase/pop-el.tsx';
import ShowcaseSlamEl from './showcase/slam-el.tsx';
import ShowcaseRiseEl from './showcase/rise-el.tsx';
import ShowcaseBlurInEl from './showcase/blur-in-el.tsx';
import ShowcaseTrackingEl from './showcase/tracking-el.tsx';
import ShowcaseFlipEl from './showcase/flip-el.tsx';
import ShowcaseFieldEl from './showcase/field-el.tsx';
import ShowcaseTerminalEl from './showcase/terminal-el.tsx';
import ShowcaseDecodeEl from './showcase/decode-el.tsx';
import ShowcaseSwapEl from './showcase/swap-el.tsx';
import ShowcaseCaptionsWorld from './showcase/captions-world.tsx';

export const meta = { title: 'Kinetic type' };

export default (
  <Composition id="showcase" background="{md.sys.color.surface}" duration={43.8} fps={30} height={1080} seed="classic-blue" variant="tonal-spot" width={1920}>
    <Group id="pop">
      <Group id="pop-look">
        <Group id="pop-frame">
          <Group id="pop-world">
            <ShowcasePopEl id="pop-el@time" duration={3.5} offset={0} start={0} time={(t) => min(t + 0, 3.1999)} />
          </Group>
        </Group>
      </Group>
    </Group>
    <Group id="slam">
      <Group id="slam-look">
        <Group id="slam-frame">
          <Group id="slam-world">
            <ShowcaseSlamEl
              id="slam-el@time"
              duration={3.5}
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
                { at: 3.466667, value: 1 },
              ]}
              start={3.2}
              time={(t) => min(t + 0, 3.1999)}
            />
          </Group>
        </Group>
      </Group>
    </Group>
    <Group id="rise">
      <Group id="rise-look">
        <Group id="rise-frame">
          <Group id="rise-world">
            <ShowcaseRiseEl
              id="rise-el@time"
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
              start={6.4}
              time={(t) => min(t + 0, 3.3999)}
            />
          </Group>
        </Group>
      </Group>
    </Group>
    <Group id="blur-in">
      <Group id="blur-in-look">
        <Group id="blur-in-frame">
          <Group id="blur-in-world">
            <ShowcaseBlurInEl
              id="blur-in-el@time"
              duration={3.5}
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
                { at: 3.466667, value: 1 },
              ]}
              start={9.8}
              time={(t) => min(t + 0, 3.1999)}
            />
          </Group>
        </Group>
      </Group>
    </Group>
    <Group id="tracking">
      <Group id="tracking-look">
        <Group id="tracking-frame">
          <Group id="tracking-world">
            <ShowcaseTrackingEl
              id="tracking-el@time"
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
              start={13}
              time={(t) => min(t + 0, 3.5999)}
            />
          </Group>
        </Group>
      </Group>
    </Group>
    <Group id="flip">
      <Group id="flip-look">
        <Group id="flip-frame">
          <Group id="flip-world">
            <ShowcaseFlipEl
              id="flip-el@time"
              duration={3.5}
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
                { at: 3.466667, value: 1 },
              ]}
              start={16.6}
              time={(t) => min(t + 0, 3.1999)}
            />
          </Group>
        </Group>
      </Group>
    </Group>
    <Group id="field">
      <Group id="field-look">
        <Group id="field-frame">
          <Group id="field-world">
            <ShowcaseFieldEl
              id="field-el@time"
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
              start={19.8}
              time={(t) => min(t + 0, 4.1999)}
            />
          </Group>
        </Group>
      </Group>
    </Group>
    <Group id="terminal">
      <Group id="terminal-look">
        <Group id="terminal-frame">
          <Group id="terminal-world">
            <ShowcaseTerminalEl
              id="terminal-el@time"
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
              start={24}
              time={(t) => min(t + 0, 4.1999)}
            />
          </Group>
        </Group>
      </Group>
    </Group>
    <Group id="decode">
      <Group id="decode-look">
        <Group id="decode-frame">
          <Group id="decode-world">
            <ShowcaseDecodeEl
              id="decode-el@time"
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
              start={28.2}
              time={(t) => min(t + 0, 3.5999)}
            />
          </Group>
        </Group>
      </Group>
    </Group>
    <Group id="swap">
      <Group id="swap-look">
        <Group id="swap-frame">
          <Group id="swap-world">
            <ShowcaseSwapEl
              id="swap-el@time"
              duration={6.3}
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
                { at: 6.266667, value: 1 },
              ]}
              start={31.8}
              time={(t) => min(t + 0, 5.9999)}
            />
          </Group>
        </Group>
      </Group>
    </Group>
    <Group id="captions">
      <Group id="captions-look">
        <Group id="captions-frame">
          <ShowcaseCaptionsWorld
            id="captions-world"
            duration={6}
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
              { at: 5.966667, value: 1 },
            ]}
            start={37.8}
          />
        </Group>
      </Group>
    </Group>
  </Composition>
);
