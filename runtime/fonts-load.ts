// The fonts a document draws with, loaded before its first frame (runtime.ts load): fonts are bundled (fontsource) so
// frames match on every machine; every glyph the document uses is preloaded, otherwise unicode-range chunks load lazily
// mid-render and frames differ run to run.
import { layersOf } from '../core/core.ts';
import type { Compiled } from '../core/types.ts';

/** `own`: the families the stage names itself (runtime.ts FONTS); any other a layer names is loaded as it is named. */
export async function loadFonts(docs: Compiled[], own: Record<string, string>) {
  const families = new Set(
    docs.flatMap((c) =>
      layersOf(c)
        .map((l) => String(l.props.font || 'sans'))
        .filter((f) => !(f in own)),
    ),
  );
  const text = docs.flatMap((c) => layersOf(c).map((l) => String(l.props.text || '') + JSON.stringify(l.props.attrs || ''))).join('');
  await Promise.all(
    ['400', '500', '600', '700', '800'].flatMap((w) => [
      document.fonts.load(`${w} 40px Roboto`, text),
      document.fonts.load(`${w} 40px "Noto Sans SC"`, text),
      document.fonts.load(`${w} 40px "Google Sans Flex Variable"`, text),
    ]),
  );
  await Promise.all(
    ['400', '500'].flatMap((w) => [document.fonts.load(`${w} 40px "Noto Serif"`, text), document.fonts.load(`${w} 40px "JetBrains Mono"`, text)]),
  );
  // the emoji face (runtime/emoji.css): only when the text has an emoji in its range
  await document.fonts.load('400 40px "Noto Color Emoji"', text);
  await Promise.all([...families].flatMap((f) => ['400', '700'].map((w) => document.fonts.load(`${w} 40px "${f}"`, text).catch(() => []))));
  await document.fonts.ready;
}
