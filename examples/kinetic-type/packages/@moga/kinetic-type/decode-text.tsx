// <decode-text> (examples/kinetic-type/components/decode-text): a line that resolves out of scrambled glyphs, as a
// terminal or a spy-film readout decodes a message. Each character starts scrambling on a wave, cycles through glyphs
// (a new one every other frame at 30 fps, seeded with the stage's hash, so every render is the same), then locks on its
// real letter with a brief flash of the primary colour. A scramble glyph is drawn centred in its real letter's room, so
// the line never jitters. It leaves by scrambling back out, faster. Sizes are at 1080p (as kinetic-line's, mono at 0.8).
//
// Three texts laid out alike carry it: the real letters once locked, the same letters in primary fading over 0.3 s (the
// flash), and the scramble in primary. `glyphs` is the set itself; the converter turns the stage's names (auto, latin,
// digits, symbols, cjk) into theirs. Spaces are not units here, so a character's place in the line (which the lock
// order reads) is its unit's spread across the whole text: exact at both ends. The units are counted from the text (a
// space between words), as `units` reads 0 here today.
// prettier-ignore
export const meta = {"preview":{"duration":3.6}};

export const params = {
  text: { type: 'string', default: 'ACCESS GRANTED', group: 'Text', translate: true },
  glyphs: { type: 'string', default: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', group: 'Look' },
  order: { type: 'string', default: 'left', group: 'Look' },
  font: { type: 'string', default: 'mono', group: 'Look' },
  size: { type: 'number', default: 0, min: 0, max: 320, group: 'Look' },
  align: { type: 'string', default: 'center', group: 'Look' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  dur: { type: 'number', default: 1.2, min: 0.3, max: 6, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  focus: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
};

export default () => (
  <Layer
    id="block"
    blur={(t) => (1 - clamp(focus, 0, 1)) * 10}
    opacity={(t) => {
      const N = len(text);
      const D = max(0.3, dur);
      const landed = delay + D + 0.25;
      const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
      const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.45) : landed + read;
      const leaving = exit > 0 ? t - out : -1;
      return (0.3 + 0.7 * clamp(focus, 0, 1)) * (1 - (leaving > 0 ? clamp(ease('in(3)', leaving - 0.3, 0.38), 0, 1) : 0));
    }}
    scale={(t) => 0.94 + 0.06 * clamp(focus, 0, 1)}
  >
    <Text
      id="real"
      align="center"
      color="{md.sys.color.on-surface}"
      font={font}
      hug={true}
      letterSpacing={font === 'mono' ? 0.04 : 0.02}
      lineHeight={1.15}
      size={
        (size > 0
          ? size
          : len(text) * (cjk(text) ? 1.8 : 1) <= 10
            ? 200
            : len(text) * (cjk(text) ? 1.8 : 1) <= 18
              ? 160
              : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                ? 112
                : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                  ? 80
                  : 60) * (font === 'mono' ? 0.8 : 1)
      }
      split="chars"
      text={text}
      unitGlyph={(t, u, units) => {
        const N = len(text);
        const D = max(0.3, dur);
        const landed = delay + D + 0.25;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.45) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const U = cjk(text) ? N : N - max(0, words(text) - 1);
        const at = U > 1 ? floor((u * (N - 1)) / (U - 1) + 0.5) : 0;
        const mid = (N - 1) / 2;
        const f = order === 'center' ? abs(at - mid) / max(1, mid) : order === 'random' ? hash(at, N + 7) : at / max(1, N - 1);
        const lockAt = delay + 0.3 * D + f * 0.7 * D;
        const appear = delay + f * 0.3 * D;
        const unlockAt = out + f * 0.25;
        const scrambling = (t >= appear && t < lockAt) || (leaving > 0 && t >= unlockAt);
        const locked = t >= lockAt && !(leaving > 0 && t >= unlockAt);
        return locked ? -1 : -2;
      }}
      unitWeight={(t, u, units) => (font === 'mono' ? 600 : 700)}
      w={1536}
      wrap={true}
      x={(t) => (align === 'left' ? -768 + size('real').w / 2 : 0)}
    />
    <Text
      id="flash"
      align="center"
      color="{md.sys.color.primary}"
      font={font}
      hug={true}
      letterSpacing={font === 'mono' ? 0.04 : 0.02}
      lineHeight={1.15}
      size={
        (size > 0
          ? size
          : len(text) * (cjk(text) ? 1.8 : 1) <= 10
            ? 200
            : len(text) * (cjk(text) ? 1.8 : 1) <= 18
              ? 160
              : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                ? 112
                : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                  ? 80
                  : 60) * (font === 'mono' ? 0.8 : 1)
      }
      split="chars"
      text={text}
      unitGlyph={(t, u, units) => {
        const N = len(text);
        const D = max(0.3, dur);
        const landed = delay + D + 0.25;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.45) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const U = cjk(text) ? N : N - max(0, words(text) - 1);
        const at = U > 1 ? floor((u * (N - 1)) / (U - 1) + 0.5) : 0;
        const mid = (N - 1) / 2;
        const f = order === 'center' ? abs(at - mid) / max(1, mid) : order === 'random' ? hash(at, N + 7) : at / max(1, N - 1);
        const lockAt = delay + 0.3 * D + f * 0.7 * D;
        const appear = delay + f * 0.3 * D;
        const unlockAt = out + f * 0.25;
        const scrambling = (t >= appear && t < lockAt) || (leaving > 0 && t >= unlockAt);
        const locked = t >= lockAt && !(leaving > 0 && t >= unlockAt);
        return locked ? -1 : -2;
      }}
      unitOpacity={(t, u, units) => {
        const N = len(text);
        const D = max(0.3, dur);
        const landed = delay + D + 0.25;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.45) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const U = cjk(text) ? N : N - max(0, words(text) - 1);
        const at = U > 1 ? floor((u * (N - 1)) / (U - 1) + 0.5) : 0;
        const mid = (N - 1) / 2;
        const f = order === 'center' ? abs(at - mid) / max(1, mid) : order === 'random' ? hash(at, N + 7) : at / max(1, N - 1);
        const lockAt = delay + 0.3 * D + f * 0.7 * D;
        const appear = delay + f * 0.3 * D;
        const unlockAt = out + f * 0.25;
        const scrambling = (t >= appear && t < lockAt) || (leaving > 0 && t >= unlockAt);
        const locked = t >= lockAt && !(leaving > 0 && t >= unlockAt);
        return locked ? clamp(1 - (t - lockAt) / 0.3, 0, 1) : 0;
      }}
      unitWeight={(t, u, units) => (font === 'mono' ? 600 : 700)}
      w={1536}
      wrap={true}
      x={(t) => (align === 'left' ? -768 + size('real').w / 2 : 0)}
    />
    <Text
      id="scramble"
      align="center"
      color="{md.sys.color.primary}"
      font={font}
      glyphs={glyphs}
      hug={true}
      letterSpacing={font === 'mono' ? 0.04 : 0.02}
      lineHeight={1.15}
      size={
        (size > 0
          ? size
          : len(text) * (cjk(text) ? 1.8 : 1) <= 10
            ? 200
            : len(text) * (cjk(text) ? 1.8 : 1) <= 18
              ? 160
              : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                ? 112
                : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                  ? 80
                  : 60) * (font === 'mono' ? 0.8 : 1)
      }
      split="chars"
      text={text}
      unitGlyph={(t, u, units) => {
        const N = len(text);
        const D = max(0.3, dur);
        const landed = delay + D + 0.25;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.45) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const U = cjk(text) ? N : N - max(0, words(text) - 1);
        const at = U > 1 ? floor((u * (N - 1)) / (U - 1) + 0.5) : 0;
        const mid = (N - 1) / 2;
        const f = order === 'center' ? abs(at - mid) / max(1, mid) : order === 'random' ? hash(at, N + 7) : at / max(1, N - 1);
        const lockAt = delay + 0.3 * D + f * 0.7 * D;
        const appear = delay + f * 0.3 * D;
        const unlockAt = out + f * 0.25;
        const scrambling = (t >= appear && t < lockAt) || (leaving > 0 && t >= unlockAt);
        const locked = t >= lockAt && !(leaving > 0 && t >= unlockAt);
        return scrambling ? floor(hash(at, floor(floor(t * 30 + 0.5) / 2)) * len(glyphs)) : -2;
      }}
      unitOpacity={(t, u, units) => {
        const N = len(text);
        const D = max(0.3, dur);
        const landed = delay + D + 0.25;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.45) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const U = cjk(text) ? N : N - max(0, words(text) - 1);
        const at = U > 1 ? floor((u * (N - 1)) / (U - 1) + 0.5) : 0;
        const mid = (N - 1) / 2;
        const f = order === 'center' ? abs(at - mid) / max(1, mid) : order === 'random' ? hash(at, N + 7) : at / max(1, N - 1);
        const lockAt = delay + 0.3 * D + f * 0.7 * D;
        const appear = delay + f * 0.3 * D;
        const unlockAt = out + f * 0.25;
        const scrambling = (t >= appear && t < lockAt) || (leaving > 0 && t >= unlockAt);
        const locked = t >= lockAt && !(leaving > 0 && t >= unlockAt);
        return scrambling ? clamp(ease('out(2)', t - appear, 0.2) * 0.75, 0, 1) : 0;
      }}
      unitWeight={(t, u, units) => (font === 'mono' ? 600 : 700)}
      w={1536}
      wrap={true}
      x={(t) => (align === 'left' ? -768 + size('real').w / 2 : 0)}
    />
    <Draw id="draw" in={[ref('real'), ref('flash'), ref('scramble')]} />
    <Output id="out" in={ref('draw')} />
  </Layer>
);
