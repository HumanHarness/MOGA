import TeaserIntroFootageIdle from './intro-footage-idle.tsx';
import TeaserVignetteIdle from './vignette-idle.tsx';
import TeaserIntroGrainIdle from './intro-grain-idle.tsx';

export default () => (
  <Group id="root">
    <Camera
      id="camera"
      duration={3.0667}
      x={960}
      y={540}
      zoom={[
        { at: 0, value: 1 },
        { at: 2.667, value: 1.07 },
      ]}
    />
    <Rect id="intro-ground" duration={3.0667} fill="#000000" fixed={true} h={1080} w={1920} x={960} y={540} />
    <TeaserIntroFootageIdle id="intro-footage@idle" duration={3.0667} y={(t) => sin((t + 0) * 1.884956 + 13) * 6} />
    <Layer id="intro-shade@idle" duration={3.0667} y={(t) => sin((t + 0) * 1.884956 + 11) * 6}>
      <Rect id="intro-shade" fill="{md.sys.color.scrim}" h={1080} opacity={0.786} w={1920} x={960} y={540} />
      <Draw id="intro-shade@idle-draw" in={[ref('intro-shade')]} />
      <Output id="intro-shade@idle-out" in={ref('intro-shade@idle-draw')} />
    </Layer>
    <Image
      id="intro-glow"
      duration={3.0667}
      h={1500}
      opacity={0.9}
      src="media/violet.webp"
      w={1500}
      x={[
        { at: 0, value: 300 },
        { at: 2.667, value: 480 },
      ]}
      y={820}
    />
    <TeaserVignetteIdle id="vignette@idle" duration={3.0667} y={(t) => sin((t + 0) * 1.884956 + 8) * 6} />
    <Layer id="frame-tl" duration={3.0667} fixed={true} x={110} y={110}>
      <Path
        id="path"
        d="M2 58 V2 H58"
        stroke="{md.sys.color.secondary-fixed}"
        strokeWidth={4}
        trimEnd={[
          { at: 0.1, value: 0 },
          { at: 1, value: 1, ease: '{video.motion.ease.draw}' },
        ]}
        x={-30}
        y={-30}
      />
      <Draw id="frame-tl-draw" in={[ref('path')]} />
      <Output id="frame-tl-out" in={ref('frame-tl-draw')} />
    </Layer>
    <Layer id="frame-br" duration={3.0667} fixed={true} x={1810} y={970}>
      <Path
        id="path"
        d="M58 2 V58 H2"
        stroke="{md.sys.color.secondary-fixed}"
        strokeWidth={4}
        trimEnd={[
          { at: 0.2, value: 0 },
          { at: 1.1, value: 1, ease: '{video.motion.ease.draw}' },
        ]}
        x={-30}
        y={-30}
      />
      <Draw id="frame-br-draw" in={[ref('path')]} />
      <Output id="frame-br-out" in={ref('frame-br-draw')} />
    </Layer>
    <Text
      id="rec"
      align="left"
      color="{md.sys.color.tertiary-fixed}"
      duration={3.0667}
      fixed={true}
      font="mono"
      letterSpacing={0.08}
      opacity={[
        { at: 0.266667, value: 0 },
        { at: 0.766667, value: 1, ease: '{video.motion.ease.fade}' },
      ]}
      size={24}
      text="● REC  EP.01 / TEAM OF BOTS"
      w={520}
      weight={500}
      x={340}
      y={112}
    />
    <Rect
      id="kicker"
      duration={3.0667}
      fill="{md.sys.color.tertiary-fixed}"
      h={12}
      radius={token('md.sys.shape.corner.full')}
      w={[
        { at: 0.166667, value: 0 },
        { at: 0.528667, value: 220, spring: '{md.sys.motion.spring.expressive.spatial.fast}' },
      ]}
      x={960}
      y={360}
    />
    <Text
      id="headline"
      align="center"
      color="{md.sys.color.secondary-fixed}"
      duration={3.0667}
      font="flex"
      letterSpacing={-0.02}
      scale={[
        { at: 1.1, value: 1 },
        { at: 1.587, value: 1.04, spring: '{md.sys.motion.spring.standard.spatial.slow}' },
      ]}
      size={196}
      split="chars"
      stagger={0.0333}
      text="Team of Bots"
      unitOpacity={[
        { at: 0.3, value: 0 },
        { at: 0.7, value: 1, ease: '{video.motion.ease.char}' },
      ]}
      unitY={[
        { at: 0.3, value: 24 },
        { at: 0.7, value: 0, ease: '{video.motion.ease.char}' },
      ]}
      weight={800}
      x={960}
      y={500}
    />
    <Text
      id="sub"
      align="center"
      color="{md.sys.color.tertiary-fixed}"
      duration={3.0667}
      opacity={[
        { at: 0.6, value: 0 },
        { at: 1.5, value: 1, ease: '{video.motion.ease.fade-slow}' },
      ]}
      size={52}
      text="一支自己的 Bot 团队"
      weight={500}
      x={960}
      y={[
        { at: 0.6, value: 680 },
        { at: 1.3, value: 640, ease: '{video.motion.ease.enter}' },
      ]}
    />
    <TeaserIntroGrainIdle id="intro-grain@idle" duration={3.0667} y={(t) => sin((t + 0) * 1.884956 + 11) * 6} />
  </Group>
);
