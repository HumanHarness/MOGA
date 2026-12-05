// A test-only entry: a long list swept as the tab column's element list is (features/row-sweep.ts), on no stage, so a
// finger can be driven over it on the headless iPad (sweep.test.tsx). It shows the row being previewed, what the rows'
// presses picked, and how far the list is scrolled.
import { mount, Scroll, signal, Text, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { rowSweep } from '../features/row-sweep';

const IDS = Array.from({ length: 40 }, (_, i) => `row-${i}`);

function List() {
  const peeked = signal<string | null>(null);
  const picked = signal<string[]>([]);
  const seen = signal<string[]>([]);
  const at = signal(0);
  const s = rowSweep({
    ids: () => IDS,
    onPeek: (id) => {
      peeked.set(id);
      if (id) seen.set([...seen(), id]);
    },
  });
  return (
    <View class="flex-1 flex-row gap-(--space-8) p-(--space-8)">
      <Scroll
        {...s.scroll}
        onScroll={(e) => {
          s.scroll.onScroll(e);
          at.set(Math.round(e.offset.y));
        }}
        class="w-80"
        style={{ height: 400 }}
        testID="list"
      >
        <View {...s.rows}>
          {IDS.map((id) => (
            <View {...s.row(id)} class={s.swept() === id ? 'bg-accent' : ''}>
              <Press onPress={() => !s.swallow() && picked.set([...picked(), id])} class="h-10 justify-center px-(--space-4)" testID={id}>
                <Text class="text-foreground">{id}</Text>
              </Press>
            </View>
          ))}
        </View>
      </Scroll>
      <View class="gap-(--space-3)">
        <Text class="text-foreground" testID="peeked">{`peeked ${peeked() ?? 'none'}`}</Text>
        <Text class="text-foreground" testID="picked">{`picked ${picked().join(',') || 'none'}`}</Text>
        <Text class="text-foreground" testID="seen">{`seen ${seen().join(',') || 'none'}`}</Text>
        <Text class="text-foreground" testID="scrolled">{`scrolled ${at()}`}</Text>
      </View>
    </View>
  );
}

mount(() => <List />);
