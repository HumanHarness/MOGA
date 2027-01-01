// Settings › General: what MOGA may use of this device's memory and of its graphics card's, and uses now.
import { cleanup, computed, signal, Text, View, type JSX } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { rpc } from '../api';
import { Segmented } from '../ui/tabs';

const MEMORY_CAPS = [0, 2, 4, 8, 16];
const gb = (n: number) => `${n.toFixed(1)} GB`;
/** What MOGA may use of this device's memory and of its GPU's, and uses now (ops/memory.ts, ops/video-memory.ts). */
export function MemoryRows(props: { Row: (p: { title: string; body?: string; children?: JSX.Element }) => JSX.Element }) {
  const Row = props.Row;
  const state = signal<Awaited<ReturnType<typeof read>> | null>(null);
  const read = () => rpc('memory', {});
  const look = () => void read().then((m) => state.set(m));
  look();
  // what is held moves as things run: read again while the page is shown
  const timer = setInterval(look, 2000);
  cleanup(() => clearInterval(timer));
  const line = () => {
    const u = state()?.in_use;
    if (!u) return '';
    const parts = { total: gb(u.total), preview: gb(u.preview), engines: gb(u.engines), rest: gb(u.rest) };
    const now = tr('settings.memory_in_use', parts);
    return u.spare ? `${now}${tr('settings.memory_spare', { spare: gb(u.spare) })}` : now;
  };
  const videoLine = () => {
    const v = state()?.video;
    if (!v?.total) return '';
    const now = tr('settings.video_memory_in_use', { used: gb(v.in_use ?? 0), total: gb(v.total) });
    return v.spare ? `${now}${tr('settings.memory_spare', { spare: gb(v.spare) })}` : now;
  };
  // a GPU with its own memory that MOGA draws on; one that works in the computer's has no limit of its own
  const total = computed(() => state()?.video.total ?? 0);
  return (
    <>
      <Row title={tr('settings.memory')} body={tr('settings.memory_body')}>
        <MemoryPick
          cap={() => state()?.cap}
          onPick={(gib) => rpc('set_memory', { gib })}
          caps={MEMORY_CAPS}
          line={line}
          testID="settings-memory"
          useID="settings-memory-use"
        />
      </Row>
      {() =>
        total() ? (
          <Row title={tr('settings.video_memory')} body={tr('settings.video_memory_body')}>
            <MemoryPick
              cap={() => state()?.video.cap}
              onPick={(gib) => rpc('set_video_memory', { gib })}
              caps={MEMORY_CAPS.filter((g) => g < total())}
              line={videoLine}
              testID="settings-video-memory"
              useID="settings-video-memory-use"
            />
          </Row>
        ) : null
      }
    </>
  );
}
/** A limit in GB, and what is used of it. */
function MemoryPick(p: {
  cap: () => number | undefined;
  onPick: (gib: number) => Promise<unknown>;
  caps: number[];
  line: () => string;
  testID: string;
  useID: string;
}) {
  // what was picked, until the engine says it
  const picked = signal<number | null>(null);
  const items = p.caps.map((g) => ({ value: String(g), label: g ? `${g} GB` : tr('settings.memory_auto') }));
  return (
    <View class="gap-(--space-3)">
      <Segmented
        value={String(picked() ?? p.cap() ?? 0)}
        onChange={(v) => {
          picked.set(Number(v));
          void p.onPick(Number(v));
        }}
        items={items}
        testID={p.testID}
      />
      <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID={p.useID}>
        {p.line()}
      </Text>
    </View>
  );
}
