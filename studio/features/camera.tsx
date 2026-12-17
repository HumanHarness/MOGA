// The camera panel: a camera's live picture in a panel a person drags anywhere, so a screen recording that shows MOGA
// can show the person explaining it too. Off until turned on in Settings (Panels); it only shows, it records nothing.
//
// On the desktop the picture is a GPU view of the Studio's own native code (`moga/camera`,
// studio/ext/moga-native/src/camera): AVFoundation on macOS, Media Foundation on Windows, each frame drawn on the
// Studio's wgpu device with no web view (#1503). In a browser (the web version, and the web target of `nsh run` and
// `nsh test`) it is the page's own getUserMedia into the panel's Video. Both say the same things in the same words
// (`Msg`), so the panel cannot tell them apart. The choice of camera, mirroring, zoom and every message are native,
// the controls in the panel's header. At 1× the picture keeps its own aspect: its tile is
// fitted to the room the panel has, by width and by height, so it is always whole and never letterboxed, however the
// panel is sized; or, with fill on, it is cropped to the body's own aspect and fills it. Zoom scales either, and wherever
// the picture is larger than the body it is cut to it and dragged to choose the part shown (camera-view.ts). Fill is
// kept with the mirror, zoom and pan per camera. They change only what the panel shows: MOGA records nothing from the
// camera.
//   Studio → camera  start (a device, or the default) | stop | mirror on or off
//   camera → Studio  { type: "devices", devices: [{ id, label }] } | { type: "live", width, height, device }
//                    | { type: "error", name }
import {
  cleanup,
  computed,
  effect,
  gpuView,
  platform,
  signal,
  Storage,
  Text,
  untracked,
  Video,
  View,
  type GestureResponderEvent,
  type PinchEvent,
  type WheelEvent,
} from 'nsh';
import { hide, registerPanel, unregisterPanel } from '../panels';
import { Picker } from '../ui/select';
import { Button, IconButton } from '../ui/button';
import { Icon } from '../ui/icon';
import { dragCursor } from '../ui/cursors';
import { inContent } from '../ui/zoom';
import { LINE } from './wheel-scrub';
import { t as tr } from 'nsh/i18n';
import { clampZoom, dragPan, frame, MAX_ZOOM, readView, stepZoom, WHOLE, zoomAt, type Fit, type View as CameraView } from './camera-view';

export const CAMERA = 'camera';

/** Whether the camera panel exists (Settings › Panels); off by default. */
export const cameraEnabled = signal(false);
/** The camera chosen (null: the system's default) and whether the picture shows mirrored, as in a mirror. */
const device = signal<string | null>(null);
const mirror = signal(true);
/** Whether the picture at 1× is whole (`contain`) or cropped to fill the body (`cover`). */
const fit = signal<Fit>('contain');
/** How far in and where, per camera ('' the system's default). */
const views = signal<Record<string, CameraView>>({});
/** The cameras the page found. */
const devices = signal<Device[]>([]);
/** The picture's own size once it shows (until then 16:9), and the room the panel's body has for it. */
const live = signal<{ width: number; height: number } | null>(null);
const room = signal({ width: 0, height: 0 });

const viewOf = () => views()[device() ?? ''] ?? WHOLE;
const setView = (v: CameraView) => {
  views.set({ ...views(), [device() ?? '']: v });
  save();
};
const picture = () => live() ?? { width: 16, height: 9 };

const KEY = 'moga.camera';
const save = () => void Storage.setItem(KEY, JSON.stringify({ enabled: cameraEnabled(), device: device(), mirror: mirror(), fit: fit(), views: views() }));

const PANEL = {
  id: CAMERA,
  get title() {
    return tr('camera.title');
  },
  icon: 'camera' as const,
  place: 'side' as const,
  order: 40,
  render: () => <CameraPane />,
  header: [
    { priority: 4, render: () => <CameraZoom /> },
    { priority: 3, words: true, render: () => <CameraFill /> },
    { priority: 2, words: true, render: () => <CameraMirror /> },
    { priority: 1, words: true, render: () => <CameraPicker /> },
  ],
};

/** Turns the camera panel on (it opens) or off (it closes and leaves the rail). */
export function setCameraEnabled(on: boolean) {
  cameraEnabled.set(on);
  save();
  if (on) registerPanel(PANEL);
  else {
    hide(CAMERA);
    unregisterPanel(CAMERA);
  }
}

/** Reads the saved choice; registers the panel when it is on. */
export async function loadCamera() {
  const v = await Storage.getItem(KEY).catch(() => null);
  if (v) {
    try {
      const s = JSON.parse(v) as { enabled?: boolean; device?: string | null; mirror?: boolean; fit?: string; views?: Record<string, unknown> };
      cameraEnabled.set(!!s.enabled);
      device.set(s.device ?? null);
      mirror.set(s.mirror ?? true);
      fit.set(s.fit === 'cover' ? 'cover' : 'contain');
      views.set(Object.fromEntries(Object.entries(s.views ?? {}).map(([k, x]) => [k, readView(x)])));
    } catch {
      /* a saved value from elsewhere: the defaults */
    }
  }
  if (cameraEnabled()) registerPanel(PANEL);
}

type Device = { id: string; label: string };
type Msg =
  | { type: 'ready' }
  | { type: 'devices'; devices: Device[] }
  | { type: 'live'; width: number; height: number; device: string }
  | { type: 'error'; name: string };

/** What went wrong, said for a person: the system refused, there is no camera, or it would not start. */
type Problem = 'denied' | 'none' | 'failed';
const PROBLEMS: Record<string, Problem> = {
  NotAllowedError: 'denied',
  SecurityError: 'denied',
  NotFoundError: 'none',
  OverconstrainedError: 'none',
};
const SAY = {
  denied: () => [tr('camera.denied'), tr('camera.denied_body')],
  none: () => [tr('camera.none'), tr('camera.none_body')],
  failed: () => [tr('camera.failed'), tr('camera.failed_body')],
} satisfies Record<Problem, () => string[]>;

// The web version's camera: the page's own getUserMedia, into the <video> of the panel's Video (found by its testID);
// the same messages as the native view, so the panel cannot tell them apart.
type Track = { stop(): void; getSettings?(): { deviceId?: string; width?: number; height?: number }; onended: (() => void) | null };
type Stream = { getTracks(): Track[]; getVideoTracks(): Track[] };
type Media = {
  getUserMedia(c: object): Promise<Stream>;
  enumerateDevices(): Promise<{ kind: string; deviceId: string; label: string }[]>;
  addEventListener(type: string, f: () => void): void;
  removeEventListener(type: string, f: () => void): void;
};
type VideoEl = {
  srcObject: Stream | null;
  muted: boolean;
  videoWidth: number;
  videoHeight: number;
  onloadedmetadata: (() => void) | null;
  onresize: (() => void) | null;
  style: { transform: string };
  play(): Promise<void>;
};
type PageWindow = { navigator: { mediaDevices?: Media }; document: { querySelector(s: string): VideoEl | null } };
/** In a browser (the web version, or the web target of `nsh run` and `nsh test`): the page's own camera. */
const IN_BROWSER = platform.os === 'web';

type Live = { width: number; height: number; device: string };
const makeFeed = () =>
  gpuView<{ run: number; device: string | null; mirror: boolean }, { devices: { devices: Device[] }; live: Live; error: { name: string } }>('moga/camera', {
    props: ['run', 'device', 'mirror'],
    events: ['devices', 'live', 'error'],
  });
/** Made the first time the panel shows on the desktop, never in a browser. */
let made: ReturnType<typeof makeFeed> | null = null;
const Feed = (props: Parameters<ReturnType<typeof makeFeed>>[0]) => (made ??= makeFeed())(props);
/** A stream a closed panel let go of, kept a moment: a panel dragged to another place mounts again at once and takes
 * it over, so the camera does not turn off and on (its light would blink). Stopped if nobody takes it. */
let kept: { stream: Stream; id: string | null; timer: ReturnType<typeof setTimeout> } | null = null;
const KEEP_MS = 800;
function pageCamera(send: (m: Msg) => void, testID: string) {
  const page = (globalThis as { top?: PageWindow }).top!;
  const md = page.navigator.mediaDevices;
  const video = () => page.document.querySelector(`[data-testid="${testID}"] video`);
  let stream: Stream | null = null;
  let want: object | null = null;
  let flip = true;
  const stop = () => {
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    const v = video();
    if (v) v.srcObject = null;
  };
  const list = async () => {
    try {
      const all = (await md?.enumerateDevices()) ?? [];
      send({ type: 'devices', devices: all.filter((d) => d.kind === 'videoinput').map((d) => ({ id: d.deviceId, label: d.label })) });
    } catch {
      /* no list: the default camera only */
    }
  };
  let current: string | null = null;
  const start = async (id: string | null) => {
    stop();
    current = id;
    const ask = (want = {});
    if (!md) return send({ type: 'error', name: 'NotSupportedError' });
    try {
      const k = kept;
      if (k) {
        clearTimeout(k.timer);
        kept = null;
        if (k.id !== id) k.stream.getTracks().forEach((t) => t.stop());
      }
      const s = k && k.id === id ? k.stream : await md.getUserMedia({ audio: false, video: id ? { deviceId: { exact: id } } : true });
      const v = video();
      if (want !== ask || !v) return s.getTracks().forEach((t) => t.stop());
      stream = s;
      v.muted = true;
      v.srcObject = s;
      v.style.transform = flip ? 'scaleX(-1)' : '';
      void v.play().catch(() => {});
      const track = s.getVideoTracks()[0];
      const st = track?.getSettings?.() ?? {};
      const shown = () =>
        send({ type: 'live', width: v.videoWidth || st.width || 16, height: v.videoHeight || st.height || 9, device: st.deviceId || id || '' });
      v.onloadedmetadata = shown;
      v.onresize = shown;
      if (v.videoWidth) shown();
      if (track) track.onended = () => want === ask && send({ type: 'error', name: 'EndedError' });
      void list();
    } catch (e) {
      if (want === ask) send({ type: 'error', name: (e as { name?: string })?.name || 'Error' });
      void list();
    }
  };
  md?.addEventListener('devicechange', list);
  queueMicrotask(() => send({ type: 'ready' }));
  return (m: { type: string; device?: string | null; on?: boolean }) => {
    if (m.type === 'start') void start(m.device ?? null);
    else if (m.type === 'stop') {
      want = null;
      if (stream) {
        const s = stream;
        if (kept) kept.stream.getTracks().forEach((t) => t.stop());
        const drop = () => {
          if (kept?.stream !== s) return;
          s.getTracks().forEach((t) => t.stop());
          kept = null;
        };
        kept = { stream: s, id: current, timer: setTimeout(drop, KEEP_MS) };
        stream = null;
      }
      stop();
      md?.removeEventListener('devicechange', list);
    } else if (m.type === 'mirror') {
      flip = !!m.on;
      const v = video();
      if (v) v.style.transform = flip ? 'scaleX(-1)' : '';
    }
  };
}

/** Keep both zoom buttons and the current value together, including in More. */
function CameraZoom() {
  const zoom = () => viewOf().zoom;
  const to = (z: number) => setView(zoomAt(room(), picture(), viewOf(), clampZoom(z), mirror(), undefined, fit()));
  return (
    <View class="flex-row items-center gap-(--space-1)">
      <IconButton
        icon="zoom-out"
        label={tr('camera.zoom_out')}
        size="sm"
        disabled={zoom() <= 1}
        onPress={() => to(stepZoom(zoom(), -1))}
        testID="camera-zoom-out"
      />
      <Text
        class="min-w-8 text-center text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground"
        accessibilityLabel={tr('camera.zoom_level', { n: zoomWord(zoom()) })}
        testID="camera-zoom-level"
      >
        {tr('camera.zoom_level', { n: zoomWord(zoom()) })}
      </Text>
      <IconButton
        icon="zoom-in"
        label={tr('camera.zoom_in')}
        size="sm"
        disabled={zoom() >= MAX_ZOOM}
        onPress={() => to(stepZoom(zoom(), 1))}
        testID="camera-zoom-in"
      />
    </View>
  );
}
function CameraFill() {
  return (
    <IconButton
      icon="scan"
      label={tr('camera.fill')}
      selected={fit() === 'cover'}
      size="sm"
      onPress={() => {
        fit.set(fit() === 'cover' ? 'contain' : 'cover');
        save();
      }}
      testID="camera-fit"
    />
  );
}
function CameraMirror() {
  return (
    <IconButton
      icon="carets-to-axis-dashed-horizontal"
      label={tr('camera.mirror')}
      selected={mirror()}
      size="sm"
      onPress={() => {
        mirror.set(!mirror());
        save();
      }}
      testID="camera-mirror"
    />
  );
}
function CameraPicker() {
  const items = () => [
    { value: '', title: tr('camera.default'), icon: 'camera' as const },
    ...devices()
      .filter((d) => d.id)
      .map((d, i) => ({ value: d.id, title: d.label || tr('camera.unnamed', { n: i + 1 }), icon: 'camera' as const })),
  ];
  return (
    <Picker
      icon="switch-camera"
      items={items()}
      value={device() ?? ''}
      onChange={(v) => {
        device.set(v || null);
        save();
      }}
      label={tr('camera.switch')}
      align="end"
      testID="camera-device"
    />
  );
}
/** How fast a wheel zooms, per point it turns. */
const WHEEL_ZOOM = 0.004;
/** A zoom as a person reads it: 1, 1.5, 2.3. */
const zoomWord = (z: number) => String(Math.round(z * 10) / 10);

function CameraPane() {
  const problem = signal<Problem | null>(null);
  let started = false;
  /** The native view's starts: each one a press of 重试 or another camera chosen (0 until the panel starts it). */
  const run = signal(0);
  const inPage = IN_BROWSER ? pageCamera((m) => onMessage(m), 'camera-video') : null;
  // the native view takes the camera and the mirror as props, and lets the camera go when it is taken down
  const tell = (m: { type: string; device?: string | null; on?: boolean }) => inPage?.(m);
  const start = () => {
    started = true;
    live.set(null);
    problem.set(null);
    tell({ type: 'mirror', on: mirror() });
    tell({ type: 'start', device: device() });
    if (!inPage) run.set(untracked(run) + 1);
  };
  // another camera chosen in the header: start it; the mirror turned there: tell the page
  effect(() => {
    device();
    untracked(() => started && start());
  });
  effect(() => {
    const on = mirror();
    untracked(() => started && tell({ type: 'mirror', on }));
  });
  // the desktop's camera starts with the panel; the page's says it is ready first
  if (!inPage) start();
  // the camera's light goes off with the panel: closed, moved behind a tab, or turned off in Settings
  cleanup(() => tell({ type: 'stop' }));
  const onMessage = (m: Msg) => {
    if (m.type === 'ready' && !started) start();
    else if (m.type === 'devices') devices.set(m.devices);
    else if (m.type === 'live') {
      problem.set(null);
      live.set({ width: m.width, height: m.height });
    } else if (m.type === 'error') {
      // the camera chosen last time is gone: the system's default instead (the effect above starts it)
      if (device() && (m.name === 'NotFoundError' || m.name === 'OverconstrainedError')) {
        device.set(null);
        save();
        return;
      }
      live.set(null);
      problem.set(PROBLEMS[m.name] ?? 'failed');
    }
  };
  const shown = computed(() => frame(room(), picture(), viewOf(), mirror(), fit()));
  // a drag moves the picture with the pointer, from where it was when the press went down
  const held = signal(false);
  let x0 = 0,
    y0 = 0,
    from: CameraView = WHOLE;
  const pan = {
    onStartShouldSetResponder: () => shown().pannable,
    onResponderGrant: (e: GestureResponderEvent) => {
      const p = inContent(e);
      x0 = p.pageX;
      y0 = p.pageY;
      from = { zoom: viewOf().zoom, pan: shown().pan };
      held.set(true);
    },
    onResponderMove: (e: GestureResponderEvent) => {
      const p = inContent(e);
      setView({ zoom: from.zoom, pan: dragPan(room(), picture(), from, p.pageX - x0, p.pageY - y0, mirror(), fit()) });
    },
    onResponderRelease: () => held.set(false),
    onResponderTerminate: () => held.set(false),
  };
  // zoomed about the pointer: the picture's point under it stays there
  const zoomBy = (k: number, at: { x: number; y: number }) => {
    const v = viewOf();
    setView(zoomAt(room(), picture(), { zoom: v.zoom, pan: shown().pan }, v.zoom * k, mirror(), at, fit()));
  };
  const wheel = (e: WheelEvent) => {
    // a mouse wheel, or Ctrl/⌘ with a touchpad (a browser's pinch), zooms: a notch (three lines) about 1.2×
    if (e.deltaMode === 'lines' || e.modifiers.control || e.modifiers.platform) {
      const d = e.deltaMode === 'lines' ? e.delta.y * LINE : e.delta.y;
      if (d) zoomBy(Math.exp(-d * WHEEL_ZOOM), e.position);
    } else if (shown().pannable) {
      // two fingers on a touchpad move the picture the way they move, as a page scrolls under them
      const v = viewOf();
      setView({ zoom: v.zoom, pan: dragPan(room(), picture(), { zoom: v.zoom, pan: shown().pan }, -e.delta.x, -e.delta.y, mirror(), fit()) });
    }
  };
  return (
    <View class="flex-1 px-(--space-3) pb-(--space-3)">
      <View class="flex-1 items-center justify-center" onLayout={(e) => room.set({ width: e.bounds.size.width, height: e.bounds.size.height })}>
        <View
          class="overflow-hidden rounded-(--radius-lg) bg-surface-container"
          style={{ width: shown().mask.width, height: shown().mask.height }}
          testID="camera-feed"
        >
          <View
            class="absolute"
            style={{ left: shown().image.x, top: shown().image.y, width: shown().image.width, height: shown().image.height }}
            testID="camera-picture"
          >
            <If
              when={!IN_BROWSER}
              else={<Video src="" muted paused={false} class="absolute inset-0" accessibilityLabel={tr('camera.device')} testID="camera-video" />}
            >
              <Feed
                run={run()}
                device={device()}
                mirror={mirror()}
                onDevices={(d: { devices: Device[] }) => onMessage({ type: 'devices', devices: d.devices })}
                onLive={(d: Live) => onMessage({ type: 'live', ...d })}
                onError={(d: { name: string }) => onMessage({ type: 'error', name: d.name })}
                class="absolute inset-0"
                accessibilityLabel={tr('camera.device')}
                testID="camera-feed-view"
              />
            </If>
          </View>
          {/* over the picture: zoomed in, a drag moves it; a wheel or a pinch
              zooms about the pointer, two fingers on a touchpad move it */}
          <View
            class="absolute inset-0"
            style={{ cursor: shown().pannable ? dragCursor(held()) : undefined }}
            {...pan}
            onWheel={wheel}
            onPinch={(e: PinchEvent) => zoomBy(1 + e.delta, e.position)}
            accessibilityLabel={tr('camera.pan')}
            testID="camera-pan"
          />
          <If when={!live()}>
            <View
              class="absolute inset-0 items-center justify-center gap-(--space-3) bg-surface-container p-(--space-4)"
              testID={`camera-${problem() ?? 'starting'}`}
            >
              <Icon name={problem() ? 'camera-off' : 'camera'} size={24} tone="muted-foreground" />
              <Text class="text-center text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">
                {problem() ? SAY[problem()!]()[0] : tr('camera.starting')}
              </Text>
              <If when={problem()}>
                <Text class="text-center text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{SAY[problem()!]()[1]}</Text>
                <Button label={tr('camera.retry')} icon="refresh-cw" variant="tonal" size="sm" onPress={start} testID="camera-retry" />
              </If>
            </View>
          </If>
        </View>
      </View>
    </View>
  );
}
