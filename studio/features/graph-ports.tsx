// A box's ports as the graph view draws them, and what each says in plain words when a hand rests on it: what the
// step takes there (in: what it works on, of: what it follows, map: what drives its values) and of what kind (a shape,
// a position and direction, a picture, particles), or, on the output, what it gives and where to drag it. The colour
// and shape say the type at a glance; the words are for a person who does not know nodes yet.
import { View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Hint } from '../ui/button';
import { BOX_W, listStep, ROW_H, type PortType } from './graph-model';
import { TYPE_LABEL } from './node-look';

const DOT = 12;
/** How big an input's dot is to a resting hand: bigger than drawn, as the output's is to a pressing one. */
const HINT_HIT = 22;

const typeWord = (t: PortType | null) => tr(t ? (`graph.type_${t}` as const) : 'graph.type_any');
/** What an input takes, in plain words. */
export function inWords(name: string, t: PortType | null): string {
  const type = typeWord(t);
  if (name === 'in' || name === 'of' || name === 'map') return tr(`graph.port_${name}` as const, { name, type });
  return tr('graph.port_other', { name, type });
}
/** What an output gives, and where to drag it. */
export const outWords = (t: PortType | null) => tr('graph.port_out', { type: typeWord(t) });

/** A port: its colour and its shape both say its type (Path a circle, Vector a diamond, Pixel a square, Points a
 * pill), so a type reads without colour too. A port that takes a list is as tall as the wires it takes. An input
 * says what it takes when a hand rests on it (`hint`). */
export function PortDot(props: { type: PortType | null; side: 'in' | 'out'; y: number; id: string; tall?: number; hint?: string }) {
  const bg = () => (props.type ? `bg-label-${TYPE_LABEL[props.type]}` : 'bg-muted-foreground');
  const t = () => props.type;
  const h = () => (props.tall && props.tall > 1 ? Math.min(ROW_H - 4, DOT + (props.tall - 1) * listStep(props.tall)) : t() === 'Points' ? DOT - 4 : DOT);
  const w = () => (t() === 'Points' ? DOT + 4 : t() === 'Vector' ? DOT - 2 : DOT);
  const x = () => (props.side === 'in' ? 0 : BOX_W);
  const round = () =>
    t() === 'Path' || t() === 'Points' || (props.tall ?? 1) > 1 ? 'rounded-(--radius-full)' : t() === 'Pixel' ? 'rounded-(--radius-xs)' : '';
  return (
    <>
      <View
        class={`absolute ${round()} ${bg()}`}
        style={{
          left: x() - w() / 2,
          top: props.y - h() / 2,
          width: w(),
          height: h(),
          pointerEvents: 'none',
          transform: t() === 'Vector' && (props.tall ?? 1) <= 1 ? [{ rotate: '45deg' }] : [],
        }}
        accessibilityLabel={props.hint ?? props.type ?? ''}
        testID={props.id}
      />
      <If when={props.hint}>
        <View
          class="absolute"
          style={{ left: x() - HINT_HIT / 2, top: props.y - Math.max(h(), HINT_HIT) / 2, width: HINT_HIT, height: Math.max(h(), HINT_HIT) }}
          tooltip={<Hint>{props.hint!}</Hint>}
          testID={`${props.id}-hint`}
        />
      </If>
    </>
  );
}
