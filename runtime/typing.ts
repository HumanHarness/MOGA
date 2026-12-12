// Typed text on the stage: a text layer's `typed` share, cadenced typing (layer.typing), and a split line entering unit
// by unit.
import { clamp, typeTimes, TYPE_FADE_FRAMES, MOTION_DEFAULTS } from '../core/core.ts';
import type { CompiledLayer } from '../core/types.ts';
import { cssBlur } from './transitions.ts';

// the characters of a text typed so far (typed: 0–1), by grapheme so CJK and emoji never split
const graphemes = (t: string) => Array.from(t);
export function typedText(text: string, typed: unknown): string {
  if (typed === undefined || typed === null || typed === '') return text;
  const g = graphemes(text);
  return g.slice(0, Math.round(clamp(Number(typed)) * g.length)).join('');
}

// cadenced typing (layer.typing): characters land on their own beats and fade in over a few frames; the caret is
// solid while typing and blinks once it waits. hold: true keeps the untyped rest's space.
export function paintTyping(e: HTMLElement, l: CompiledLayer, p: Record<string, any>, full: string, lt: number, fps: number) {
  const g = graphemes(full);
  const at = typeTimes(full, l.typing!, fps);
  e.replaceChildren();
  let solid = '';
  const flush = () => {
    if (solid) e.appendChild(document.createTextNode(solid));
    solid = '';
  };
  let shown = 0;
  g.forEach((ch, i) => {
    const a = clamp(((lt - at[i]) * fps) / TYPE_FADE_FRAMES);
    if (lt < at[i]) return;
    shown = i + 1;
    if (a >= 1) solid += ch;
    else {
      flush();
      const s = document.createElement('span');
      s.textContent = ch;
      s.style.opacity = String(Math.max(a, 0.15));
      e.appendChild(s);
    }
  });
  flush();
  const typing = shown > 0 && lt < at[g.length - 1] + 2 / fps;
  if (p.caret) {
    const c = document.createElement('span');
    c.className = 'caret';
    c.style.opacity = typing || Math.floor(lt * 2) % 2 === 0 ? '1' : '0';
    e.appendChild(c);
  }
  if (p.hold === true && shown < g.length) {
    const rest = document.createElement('span');
    rest.style.visibility = 'hidden';
    rest.textContent = g.slice(shown).join('');
    e.appendChild(rest);
  }
}

// A split text layer enters unit by unit (characters, or words): its "char:*" props (opacity, y in px, blur in px,
// scale, fontWeight) are evaluated for unit i at lt − its delay (stagger per step, from staggerFrom, bent by staggerEase),
// so one preset gives each unit the same move, one after another. at: the layer's props at a time; delays: each unit's.
function units(text: string, by: string): string[] {
  if (by === 'word') return text.split(/(\s+)/).filter((u) => u !== '');
  return Array.from(text);
}
export function paintUnits(
  e: HTMLElement & { _units?: string },
  l: CompiledLayer,
  text: string,
  lt: number,
  at: (lt: number) => Record<string, any>,
  delays: (n: number) => number[],
) {
  const split = String(l.props.split);
  const key = split + '|' + text;
  if (e._units !== key) {
    e.replaceChildren(
      ...units(text, split).map((u) => {
        if (/^\s+$/.test(u)) return document.createTextNode(u);
        const span = document.createElement('span');
        span.className = 'unit';
        span.textContent = u;
        return span;
      }),
    );
    e._units = key;
  }
  const spans = e.querySelectorAll<HTMLSpanElement>(':scope > .unit');
  const d = delays(spans.length);
  let i = 0;
  for (const span of spans) {
    const q = at(lt - d[i]!);
    const v = (k: string) => (q[k] === undefined ? MOTION_DEFAULTS[k]! : Number(q[k]));
    span.style.opacity = String(clamp(v('char:opacity')));
    span.style.transform = `translateY(${v('char:y')}px) scale(${v('char:scale')})`;
    const b = v('char:blur');
    span.style.filter = cssBlur(b);
    // a weight wave: each unit's weight on the same curve, one after another (with font: flex it moves smoothly)
    span.style.fontWeight = q['char:fontWeight'] === undefined ? '' : String(Number(q['char:fontWeight']));
    i++;
  }
}
