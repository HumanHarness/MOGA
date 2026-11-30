// The preview: MOGA's own stage in a web view (the renderer's page, so what shows is what renders), a scrubber, and
// circling: drag over the frame to pick a region; the stage says which layers are inside it.
import { computed, effect, signal, Text, View, WebView, type WebViewRef } from 'nsh';
import { Slider } from 'nsh/base';
import { Picker } from '../ui/select';
import { Button, IconButton } from '../ui/button';
import { Chip } from '../ui/chip';
import type { Region } from '../api';
import { server } from '../api';
import { circling, composition, fmt, info, lint, mode, openComposition, playhead, playing, quote, selection, setMode, timeline } from '../store';
import { regionText } from './describe';

let web: WebViewRef | null = null;
const post = (m: object) => web?.postMessage(JSON.stringify(m));
const ready = signal(false);
const stageHtml = signal('');
let hitWaiter: ((r: { scene: string; layers: string[] }) => void) | null = null;

// the stage page, loaded as HTML with the server as its base: NSH puts its message bridge into it on every platform
effect(() => {
  const base = server();
  fetch(`${base}/runtime/stage.html`)
    .then((r) => r.text())
    .then(stageHtml.set)
    .catch(() => stageHtml.set(''));
});

function onMessage(data: string) {
  let m: { type: string; duration?: number; scene?: string; layers?: string[] };
  try {
    m = JSON.parse(data);
  } catch {
    return;
  }
  if (m.type === 'hello') load();
  else if (m.type === 'loaded') {
    ready.set(true);
    post({ type: 'frame', t: playhead() });
  } else if (m.type === 'hit') hitWaiter?.({ scene: m.scene ?? '', layers: m.layers ?? [] });
}
function load() {
  if (composition()) post({ type: 'load', composition: composition(), theme: mode() });
}
// keep the stage on the composition, theme and time the app shows
effect(() => {
  composition();
  ready.set(false);
  load();
});
effect(() => post({ type: 'theme', theme: mode() }));
effect(() => {
  if (ready()) post({ type: 'frame', t: playhead() });
});

// play in real time from the playhead
let timer: ReturnType<typeof setInterval> | undefined;
effect(() => {
  clearInterval(timer);
  if (!playing()) return;
  const start = Date.now() - playhead() * 1000;
  timer = setInterval(() => {
    const d = timeline()?.duration ?? 0;
    const t = (Date.now() - start) / 1000;
    if (t >= d) {
      playhead.set(Math.max(0, d - 1 / 30));
      playing.set(false);
    } else playhead.set(t);
  }, 1000 / 30);
});

function hit(t: number, region: Region) {
  return new Promise<{ scene: string; layers: string[] }>((resolve) => {
    hitWaiter = resolve;
    post({ type: 'hit', t, region });
    setTimeout(() => resolve({ scene: '', layers: [] }), 1500);
  });
}

/** The frame and the layer a person draws a region on. Coordinates are composition pixels. */
function Circling(props: { width: number; height: number }) {
  const from = signal<{ x: number; y: number } | null>(null);
  const to = signal<{ x: number; y: number } | null>(null);
  const k = computed(() => props.width / (timeline()?.width ?? 1920));
  const box = computed(() => {
    const a = from(),
      b = to();
    if (!a || !b) return null;
    return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
  });
  const finish = async () => {
    const b = box();
    from.set(null);
    to.set(null);
    if (!b || b.w < 6 || b.h < 6) return;
    const region = { x: b.x / k(), y: b.y / k(), w: b.w / k(), h: b.h / k() };
    const t = +playhead().toFixed(3);
    const r = await hit(t, region);
    selection.set({
      scope: 'frame',
      t,
      region,
      layers: r.layers,
      scene: r.scene || undefined,
      label: `圈选 ${regionText(region)}${r.layers.length ? ' · ' + r.layers.join('、') : ''}`,
    });
    circling.set(false);
  };
  return (
    <View
      class="absolute inset-0"
      testID="circle-area"
      onStartShouldSetResponder={() => true}
      onResponderGrant={(e) => {
        playing.set(false);
        from.set({ x: e.locationX, y: e.locationY });
        to.set({ x: e.locationX, y: e.locationY });
      }}
      onResponderMove={(e) => to.set({ x: e.locationX, y: e.locationY })}
      onResponderRelease={finish}
    >
      <If when={box()}>
        <View
          class="absolute rounded-(--radius-sm) border-2 border-primary bg-primary/10"
          style={{ left: box()!.x, top: box()!.y, width: box()!.w, height: box()!.h }}
        />
      </If>
    </View>
  );
}

/** The region already picked, drawn over the frame while it is selected. */
function PickedRegion(props: { width: number }) {
  const s = computed(() => selection());
  const k = computed(() => props.width / (timeline()?.width ?? 1920));
  return (
    <If when={s()?.region && Math.abs((s()!.t ?? 0) - playhead()) < 0.02}>
      <View
        class="absolute rounded-(--radius-sm) border-2 border-primary"
        style={{ left: s()!.region!.x * k(), top: s()!.region!.y * k(), width: s()!.region!.w * k(), height: s()!.region!.h * k() }}
      />
    </If>
  );
}

function Toolbar() {
  const status = computed(() => {
    const l = lint();
    if (!l) return { label: '检查中', tone: 'neutral' as const };
    if (l.errors) return { label: `${l.errors} 个错误`, tone: 'bad' as const };
    if (l.warnings) return { label: `${l.warnings} 个提醒`, tone: 'neutral' as const };
    return { label: '检查通过', tone: 'good' as const };
  });
  return (
    <View class="h-14 flex-row items-center gap-2 px-4">
      <Picker
        items={(info()?.compositions ?? []).map((c) => ({ value: c.name, title: `${c.title} · ${c.duration.toFixed(1)} s` }))}
        value={composition() || null}
        onChange={openComposition}
        label="Composition"
        testID="composition-picker"
      />
      <View class="flex-1" />
      <Chip label={status().label} icon={status().tone === 'bad' ? 'circle-exclamation-point' : 'shield-check'} tone={status().tone} testID="lint-status" />
      <IconButton
        icon={mode() === 'dark' ? 'sun' : 'moon'}
        label={mode() === 'dark' ? '浅色' : '深色'}
        onPress={() => setMode(mode() === 'dark' ? 'light' : 'dark')}
        testID="theme"
      />
    </View>
  );
}

export function PreviewPane() {
  // the frame fits the room it has, by width and by height, at the composition's aspect
  const room = signal({ width: 0, height: 0 });
  const size = computed(() => {
    const w = timeline()?.width ?? 16,
      h = timeline()?.height ?? 9;
    const k = Math.max(0, Math.min(room().width / w, room().height / h));
    return { width: Math.floor(w * k), height: Math.floor(h * k) };
  });
  const d = computed(() => timeline()?.duration ?? 1);
  return (
    <View class="flex-1 bg-surface-container">
      <Toolbar />
      <View class="flex-1 items-center justify-center px-6" onLayout={(e) => room.set({ width: e.bounds.size.width - 48, height: e.bounds.size.height })}>
        <View
          class="overflow-hidden rounded-(--radius-xl) bg-surface-container-lowest"
          style={{ width: size().width, height: size().height }}
          testID="stage-frame"
        >
          <If when={stageHtml()}>
            <WebView
              ref={(r) => (web = r)}
              html={stageHtml()}
              baseUrl={`${server()}/runtime/stage.html`}
              scrollable={false}
              onMessage={(e) => onMessage(e.data)}
              class="absolute inset-0"
              testID="stage"
            />
          </If>
          <PickedRegion width={size().width} />
          <If when={circling()}>
            <Circling width={size().width} height={size().height} />
          </If>
        </View>
      </View>
      <View class="gap-2 px-6 pb-2 pt-2">
        <View class="flex-row items-center gap-3">
          <IconButton
            icon={playing() ? 'pause' : 'play'}
            label={playing() ? '暂停' : '播放'}
            variant="filled"
            onPress={() => playing.set(!playing())}
            testID="play"
          />
          <View class="flex-1">
            <Slider
              value={playhead()}
              min={0}
              max={Math.max(d() - 1 / 30, 0.01)}
              step={1 / 30}
              onChange={({ value }) => {
                playing.set(false);
                playhead.set(value as number);
              }}
              accessibilityLabel="时间"
              class="h-8 justify-center"
              trackClass="h-1 rounded-(--radius-full) bg-muted"
              rangeClass="rounded-(--radius-full) bg-primary"
              thumbClass="h-4 w-4 rounded-(--radius-full) bg-primary"
            />
          </View>
          <Text class="w-28 text-right text-xs text-muted-foreground" testID="clock">
            {fmt(playhead(), timeline()?.fps ?? 30)}
          </Text>
          <Button
            label={circling() ? '取消圈选' : '圈选'}
            icon="scan"
            variant={circling() ? 'filled' : 'tonal'}
            size="sm"
            onPress={() => circling.set(!circling())}
            testID="circle"
          />
        </View>
      </View>
    </View>
  );
}

export { quote };
