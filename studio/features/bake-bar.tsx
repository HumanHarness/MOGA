// The baked preview on screen (bake-status.ts): under the play bar's track a strip, as an editor's render bar, green
// where the seconds are baked (they play at the film's rate), red where this computer could not paint them at that rate
// and they are not baked yet, the primary colour on the second baking now; and over the preview, while playing waits
// for seconds to bake (bake-buffer.ts), how many are baked, with a button that plays on live instead.
import { computed, signal, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { WEB } from '../api';
import { Button, Hint } from '../ui/button';
import { CircularProgress } from '../ui/progress';
import { composition, duration } from '../store';
import { bakeView, ready, slowSeconds } from './bake-status';
import { playThrough, waiting } from './bake-buffer';

type Part = { from: number; to: number; look: 'baked' | 'slow' | 'baking' };
const FILL: Record<Part['look'], string> = { baked: 'bg-good-strong', slow: 'bg-destructive', baking: 'bg-primary' };

/** The strip under the play bar's track, from `from` to `to` (seconds) of its width. */
export function BakeBar(props: { from: number; to: number }) {
  const width = signal(0);
  const parts = computed<Part[]>(() => {
    const name = composition();
    const v = bakeView();
    if (WEB || !name || !v.key.startsWith(`${name}|`)) return [];
    const slow = slowSeconds().get(name);
    const out: Part[] = [];
    for (let s = 0; s < Math.ceil(duration()); s++) {
      const look = v.baking === s ? 'baking' : v.baked.has(s) ? 'baked' : slow?.has(s) && !v.live.has(s) ? 'slow' : null;
      if (!look) continue;
      const prev = out[out.length - 1];
      if (prev && prev.look === look && prev.to === s) prev.to = s + 1;
      else out.push({ from: s, to: s + 1, look });
    }
    return out;
  });
  const x = (t: number) => ((Math.max(props.from, Math.min(props.to, t)) - props.from) / (props.to - props.from || 1)) * width();
  return (
    <View
      class="absolute inset-x-0 bottom-(--space-1) h-1"
      style={{ pointerEvents: parts().length ? 'auto' : 'none' }}
      onLayout={(e) => width.set(e.bounds.size.width)}
      tooltip={<Hint>{tr('preview.bake_bar')}</Hint>}
      testID="bake-bar"
    >
      {parts().map((p) => (
        <View
          class={`absolute top-0 bottom-0 rounded-(--radius-full) ${FILL[p.look]}`}
          style={{ left: x(p.from), width: Math.max(2, x(p.to) - x(p.from) - 1) }}
          testID={`bake-bar-${p.look}`}
        />
      ))}
    </View>
  );
}

/** Over the preview while playing waits for seconds to bake: how many are baked, and playing on live. */
export function BufferNote() {
  const done = () => {
    const b = waiting();
    const v = bakeView();
    return b ? b.seconds.filter((s) => ready(v, s)).length : 0;
  };
  return (
    <If when={waiting()}>
      <View
        class="mx-(--space-7) mb-(--space-2) flex-row flex-wrap items-center gap-(--space-3) rounded-(--radius-lg) bg-secondary-container px-(--space-4) py-(--space-2)"
        testID="buffer-note"
      >
        <CircularProgress value={() => (waiting()?.seconds.length ? done() / waiting()!.seconds.length : null)} size={16} />
        <Text class="flex-1 tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-on-secondary-container">
          {tr('preview.buffering', { done: done(), n: waiting()?.seconds.length ?? 0 })}
        </Text>
        <Button label={tr('preview.play_through')} variant="text" size="sm" onPress={playThrough} testID="buffer-play-through" />
      </View>
    </If>
  );
}
