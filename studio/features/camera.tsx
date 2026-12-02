// The camera panel: a camera's live picture in a panel a person drags anywhere, so a screen recording that shows MOGA
// can show the person explaining it too. Off until turned on in Settings (Panels); it only shows, it records nothing.
//
// NSH has no camera view of its own, so the picture comes from a web view's getUserMedia (granted by
// `capabilities.webview.media` in nsh.json, which also writes the macOS camera usage string and entitlement), on a page
// the server serves (runtime/camera.html) so it has a real origin. The page shows the picture and nothing else; the
// choice of camera, mirroring and every message are native. Desktop only: the web version's web views are frames
// without the camera. The picture keeps
// its own aspect: its tile is fitted to the room the panel has, by width and by height, so it is always whole and
// never letterboxed, however the panel is sized.
//   Studio → page  { type: "start", device } | { type: "stop" } | { type: "mirror", on }
//   page → Studio  { type: "ready" } | { type: "devices", devices: [{ id, label }] } | { type: "live", width, height, device }
//                  | { type: "error", name }
import { cleanup, computed, platform, signal, Storage, Text, Video, View, WebView, type WebViewRef } from 'nsh';
import { base } from '../api';
import { hide, registerPanel, unregisterPanel } from '../panels';
import { Picker } from '../ui/select';
import { Button, IconButton } from '../ui/button';
import { Icon } from '../ui/icon';
import { t as tr } from 'nsh/i18n';

export const CAMERA = 'camera';

/** Whether the camera panel exists (Settings › Panels); off by default. */
export const cameraEnabled = signal(false);
/** The camera chosen (null: the system's default) and whether the picture shows mirrored, as in a mirror. */
const device = signal<string | null>(null);
const mirror = signal(true);

const KEY = 'moga.camera';
const save = () => void Storage.setItem(KEY, JSON.stringify({ enabled: cameraEnabled(), device: device(), mirror: mirror() }));

const PANEL = {
  id: CAMERA,
  get title() {
    return tr('camera.title');
  },
  icon: 'camera' as const,
  place: 'side' as const,
  order: 40,
  render: () => <CameraPane />,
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
      const s = JSON.parse(v) as { enabled?: boolean; device?: string | null; mirror?: boolean };
      cameraEnabled.set(!!s.enabled);
      device.set(s.device ?? null);
      mirror.set(s.mirror ?? true);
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
// the same messages as runtime/camera.html, so the panel cannot tell them apart.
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
/** In a browser (the web version, or the web target of `nsh run` and `nsh test`), where web views get no camera. */
const IN_BROWSER = platform.os === 'web';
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

function CameraPane() {
  let web: WebViewRef | undefined;
  const devices = signal<Device[]>([]);
  /** The picture's own size once it shows; until then the tile holds 16:9. */
  const live = signal<{ width: number; height: number } | null>(null);
  const problem = signal<Problem | null>(null);
  const room = signal({ width: 0, height: 0 });
  let started = false;
  const inPage = IN_BROWSER ? pageCamera((m) => onMessage(JSON.stringify(m)), 'camera-video') : null;
  const tell = (m: { type: string; device?: string | null; on?: boolean }) => (inPage ? inPage(m) : web?.postMessage(JSON.stringify(m)));
  const start = () => {
    started = true;
    live.set(null);
    problem.set(null);
    tell({ type: 'mirror', on: mirror() });
    tell({ type: 'start', device: device() });
  };
  // the camera's light goes off with the panel: closed, moved behind a tab, or turned off in Settings
  cleanup(() => tell({ type: 'stop' }));
  const onMessage = (data: string) => {
    const m = JSON.parse(data) as Msg;
    if (m.type === 'ready' && !started) start();
    else if (m.type === 'devices') devices.set(m.devices);
    else if (m.type === 'live') {
      problem.set(null);
      live.set({ width: m.width, height: m.height });
    } else if (m.type === 'error') {
      // the camera chosen last time is gone: the system's default instead
      if (device() && (m.name === 'NotFoundError' || m.name === 'OverconstrainedError')) {
        device.set(null);
        save();
        return start();
      }
      live.set(null);
      problem.set(PROBLEMS[m.name] ?? 'failed');
    }
  };
  const fit = computed(() => {
    const a = live() ?? { width: 16, height: 9 };
    const k = Math.max(0, Math.min(room().width / a.width, room().height / a.height));
    return { width: Math.floor(a.width * k), height: Math.floor(a.height * k) };
  });
  const items = () => [
    { value: '', title: tr('camera.default') },
    ...devices()
      .filter((d) => d.id)
      .map((d, i) => ({ value: d.id, title: d.label || tr('camera.unnamed', { n: i + 1 }) })),
  ];
  return (
    <View class="flex-1 gap-(--space-2) px-(--space-3) pb-(--space-3)">
      <View class="flex-row items-center gap-(--space-2)">
        <View class="min-w-0 flex-1">
          <Picker
            items={items()}
            value={device() ?? ''}
            onChange={(v) => {
              device.set(v || null);
              save();
              start();
            }}
            label={tr('camera.device')}
            grow
            testID="camera-device"
          />
        </View>
        <IconButton
          icon="carets-to-axis-dashed-horizontal"
          label={tr('camera.mirror')}
          selected={mirror()}
          size="sm"
          onPress={() => {
            mirror.set(!mirror());
            save();
            tell({ type: 'mirror', on: mirror() });
          }}
          testID="camera-mirror"
        />
      </View>
      <View class="flex-1 items-center justify-center" onLayout={(e) => room.set({ width: e.bounds.size.width, height: e.bounds.size.height })}>
        <View class="overflow-hidden rounded-(--radius-lg) bg-surface-container" style={{ width: fit().width, height: fit().height }} testID="camera-feed">
          <If
            when={!IN_BROWSER}
            else={<Video src="" muted paused={false} class="absolute inset-0" accessibilityLabel={tr('camera.device')} testID="camera-video" />}
          >
            <WebView
              ref={(r) => (web = r)}
              // a page of the server's own: a real origin on localhost, the secure context getUserMedia needs
              src={`${base()}/runtime/camera.html`}
              scrollable={false}
              onLoad={() => !started && start()}
              onMessage={(e) => onMessage(e.data)}
              class="absolute inset-0"
              testID="camera-page"
            />
          </If>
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
