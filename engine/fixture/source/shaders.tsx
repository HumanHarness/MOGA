// The shader presets of engine/library/shaders, each a filter on its own card: one import, its parameters, keyframes
// on some (chromatic aberration, pixelate, dissolve).
import ChromaticAberration from '../../library/shaders/chromatic-aberration.tsx';
import Scanlines from '../../library/shaders/scanlines.tsx';
import CRT from '../../library/shaders/crt.tsx';
import Vignette from '../../library/shaders/vignette.tsx';
import FilmGrain from '../../library/shaders/film-grain.tsx';
import Pixelate from '../../library/shaders/pixelate.tsx';
import Glitch from '../../library/shaders/glitch.tsx';
import Halftone from '../../library/shaders/halftone.tsx';
import Posterize from '../../library/shaders/posterize.tsx';
import Duotone from '../../library/shaders/duotone.tsx';
import Wave from '../../library/shaders/wave.tsx';
import Dissolve from '../../library/shaders/dissolve.tsx';

export default (
  <Composition id="shaders" width={1280} height={720} fps={30} duration={2} background="#101018">
    <Layer id="chromatic-aberration-card" x={170} y={130}>
      <Rect id="chromatic-aberration-plate" w={280} h={190} radius={24} fill="#3d6fd8" />
      <Ellipse id="chromatic-aberration-sun" x={-70} y={-30} w={90} h={90} fill="#f5c26b" />
      <Rect id="chromatic-aberration-bar" x={40} y={40} w={150} h={36} radius={18} fill="#ffffff" />
      <Text id="chromatic-aberration-name" y={-62} x={40} text="ChromaticAberration" size={20} color="#ffffff" />
      <Draw
        id="chromatic-aberration-draw"
        in={[ref('chromatic-aberration-plate'), ref('chromatic-aberration-sun'), ref('chromatic-aberration-bar'), ref('chromatic-aberration-name')]}
      />
      <ChromaticAberration id="chromatic-aberration" in={ref('chromatic-aberration-draw')} amount={(t) => 3 + 5 * t} />
      <Output id="chromatic-aberration-out" in={ref('chromatic-aberration')} />
    </Layer>
    <Layer id="scanlines-card" x={490} y={130}>
      <Rect id="scanlines-plate" w={280} h={190} radius={24} fill="#3d6fd8" />
      <Ellipse id="scanlines-sun" x={-70} y={-30} w={90} h={90} fill="#f5c26b" />
      <Rect id="scanlines-bar" x={40} y={40} w={150} h={36} radius={18} fill="#ffffff" />
      <Text id="scanlines-name" y={-62} x={40} text="Scanlines" size={20} color="#ffffff" />
      <Draw id="scanlines-draw" in={[ref('scanlines-plate'), ref('scanlines-sun'), ref('scanlines-bar'), ref('scanlines-name')]} />
      <Scanlines id="scanlines" in={ref('scanlines-draw')} strength={0.45} roll={12} />
      <Output id="scanlines-out" in={ref('scanlines')} />
    </Layer>
    <Layer id="crt-card" x={810} y={130}>
      <Rect id="crt-plate" w={280} h={190} radius={24} fill="#3d6fd8" />
      <Ellipse id="crt-sun" x={-70} y={-30} w={90} h={90} fill="#f5c26b" />
      <Rect id="crt-bar" x={40} y={40} w={150} h={36} radius={18} fill="#ffffff" />
      <Text id="crt-name" y={-62} x={40} text="CRT" size={20} color="#ffffff" />
      <Draw id="crt-draw" in={[ref('crt-plate'), ref('crt-sun'), ref('crt-bar'), ref('crt-name')]} />
      <CRT id="crt" in={ref('crt-draw')} curve={0.6} scanlines={0.4} grille={0.4} />
      <Output id="crt-out" in={ref('crt')} />
    </Layer>
    <Layer id="vignette-card" x={1130} y={130}>
      <Rect id="vignette-plate" w={280} h={190} radius={24} fill="#3d6fd8" />
      <Ellipse id="vignette-sun" x={-70} y={-30} w={90} h={90} fill="#f5c26b" />
      <Rect id="vignette-bar" x={40} y={40} w={150} h={36} radius={18} fill="#ffffff" />
      <Text id="vignette-name" y={-62} x={40} text="Vignette" size={20} color="#ffffff" />
      <Draw id="vignette-draw" in={[ref('vignette-plate'), ref('vignette-sun'), ref('vignette-bar'), ref('vignette-name')]} />
      <Vignette id="vignette" in={ref('vignette-draw')} amount={0.9} size={0.35} color="#000000" />
      <Output id="vignette-out" in={ref('vignette')} />
    </Layer>
    <Layer id="film-grain-card" x={170} y={360}>
      <Rect id="film-grain-plate" w={280} h={190} radius={24} fill="#3d6fd8" />
      <Ellipse id="film-grain-sun" x={-70} y={-30} w={90} h={90} fill="#f5c26b" />
      <Rect id="film-grain-bar" x={40} y={40} w={150} h={36} radius={18} fill="#ffffff" />
      <Text id="film-grain-name" y={-62} x={40} text="FilmGrain" size={20} color="#ffffff" />
      <Draw id="film-grain-draw" in={[ref('film-grain-plate'), ref('film-grain-sun'), ref('film-grain-bar'), ref('film-grain-name')]} />
      <FilmGrain id="film-grain" in={ref('film-grain-draw')} amount={0.5} size={2} />
      <Output id="film-grain-out" in={ref('film-grain')} />
    </Layer>
    <Layer id="pixelate-card" x={490} y={360}>
      <Rect id="pixelate-plate" w={280} h={190} radius={24} fill="#3d6fd8" />
      <Ellipse id="pixelate-sun" x={-70} y={-30} w={90} h={90} fill="#f5c26b" />
      <Rect id="pixelate-bar" x={40} y={40} w={150} h={36} radius={18} fill="#ffffff" />
      <Text id="pixelate-name" y={-62} x={40} text="Pixelate" size={20} color="#ffffff" />
      <Draw id="pixelate-draw" in={[ref('pixelate-plate'), ref('pixelate-sun'), ref('pixelate-bar'), ref('pixelate-name')]} />
      <Pixelate
        id="pixelate"
        in={ref('pixelate-draw')}
        size={[
          { at: 0, value: 24 },
          { at: 2, value: 6 },
        ]}
      />
      <Output id="pixelate-out" in={ref('pixelate')} />
    </Layer>
    <Layer id="glitch-card" x={810} y={360}>
      <Rect id="glitch-plate" w={280} h={190} radius={24} fill="#3d6fd8" />
      <Ellipse id="glitch-sun" x={-70} y={-30} w={90} h={90} fill="#f5c26b" />
      <Rect id="glitch-bar" x={40} y={40} w={150} h={36} radius={18} fill="#ffffff" />
      <Text id="glitch-name" y={-62} x={40} text="Glitch" size={20} color="#ffffff" />
      <Draw id="glitch-draw" in={[ref('glitch-plate'), ref('glitch-sun'), ref('glitch-bar'), ref('glitch-name')]} />
      <Glitch id="glitch" in={ref('glitch-draw')} amount={0.8} />
      <Output id="glitch-out" in={ref('glitch')} />
    </Layer>
    <Layer id="halftone-card" x={1130} y={360}>
      <Rect id="halftone-plate" w={280} h={190} radius={24} fill="#3d6fd8" />
      <Ellipse id="halftone-sun" x={-70} y={-30} w={90} h={90} fill="#f5c26b" />
      <Rect id="halftone-bar" x={40} y={40} w={150} h={36} radius={18} fill="#ffffff" />
      <Text id="halftone-name" y={-62} x={40} text="Halftone" size={20} color="#ffffff" />
      <Draw id="halftone-draw" in={[ref('halftone-plate'), ref('halftone-sun'), ref('halftone-bar'), ref('halftone-name')]} />
      <Halftone id="halftone" in={ref('halftone-draw')} size={9} />
      <Output id="halftone-out" in={ref('halftone')} />
    </Layer>
    <Layer id="posterize-card" x={170} y={590}>
      <Rect id="posterize-plate" w={280} h={190} radius={24} fill="#3d6fd8" />
      <Ellipse id="posterize-sun" x={-70} y={-30} w={90} h={90} fill="#f5c26b" />
      <Rect id="posterize-bar" x={40} y={40} w={150} h={36} radius={18} fill="#ffffff" />
      <Text id="posterize-name" y={-62} x={40} text="Posterize" size={20} color="#ffffff" />
      <Draw id="posterize-draw" in={[ref('posterize-plate'), ref('posterize-sun'), ref('posterize-bar'), ref('posterize-name')]} />
      <Posterize id="posterize" in={ref('posterize-draw')} levels={3} />
      <Output id="posterize-out" in={ref('posterize')} />
    </Layer>
    <Layer id="duotone-card" x={490} y={590}>
      <Rect id="duotone-plate" w={280} h={190} radius={24} fill="#3d6fd8" />
      <Ellipse id="duotone-sun" x={-70} y={-30} w={90} h={90} fill="#f5c26b" />
      <Rect id="duotone-bar" x={40} y={40} w={150} h={36} radius={18} fill="#ffffff" />
      <Text id="duotone-name" y={-62} x={40} text="Duotone" size={20} color="#ffffff" />
      <Draw id="duotone-draw" in={[ref('duotone-plate'), ref('duotone-sun'), ref('duotone-bar'), ref('duotone-name')]} />
      <Duotone id="duotone" in={ref('duotone-draw')} dark="#1b1464" light="#ffb000" />
      <Output id="duotone-out" in={ref('duotone')} />
    </Layer>
    <Layer id="wave-card" x={810} y={590}>
      <Rect id="wave-plate" w={280} h={190} radius={24} fill="#3d6fd8" />
      <Ellipse id="wave-sun" x={-70} y={-30} w={90} h={90} fill="#f5c26b" />
      <Rect id="wave-bar" x={40} y={40} w={150} h={36} radius={18} fill="#ffffff" />
      <Text id="wave-name" y={-62} x={40} text="Wave" size={20} color="#ffffff" />
      <Draw id="wave-draw" in={[ref('wave-plate'), ref('wave-sun'), ref('wave-bar'), ref('wave-name')]} />
      <Wave id="wave" in={ref('wave-draw')} amount={6} wavelength={60} />
      <Output id="wave-out" in={ref('wave')} />
    </Layer>
    <Layer id="dissolve-card" x={1130} y={590}>
      <Rect id="dissolve-plate" w={280} h={190} radius={24} fill="#3d6fd8" />
      <Ellipse id="dissolve-sun" x={-70} y={-30} w={90} h={90} fill="#f5c26b" />
      <Rect id="dissolve-bar" x={40} y={40} w={150} h={36} radius={18} fill="#ffffff" />
      <Text id="dissolve-name" y={-62} x={40} text="Dissolve" size={20} color="#ffffff" />
      <Draw id="dissolve-draw" in={[ref('dissolve-plate'), ref('dissolve-sun'), ref('dissolve-bar'), ref('dissolve-name')]} />
      <Dissolve
        id="dissolve"
        in={ref('dissolve-draw')}
        progress={[
          { at: 0, value: 0 },
          { at: 2, value: 1 },
        ]}
        softness={0.15}
        size={24}
      />
      <Output id="dissolve-out" in={ref('dissolve')} />
    </Layer>
  </Composition>
);
