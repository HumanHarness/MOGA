// A project plugin's panel: its page in a WebView, served by moga serve next to the operations it calls. The Studio
// tells it what is open and where the playhead is; it can ask the Studio to seek, open a tab or quote a moment.
//   Studio → page  { type: "context", composition, asset, playhead, theme }
//   page → Studio  { type: "seek", t } | { type: "open", kind: "composition" | "asset", name } | { type: "quote", t, to? }
import { effect, WebView, type WebViewRef } from 'nsh';
import { op, server } from '../api';
import { asset, composition, mode, openTab, playhead, playing, quote } from '../store';
import { registerPanel } from '../panels';
import type { IconName } from '../ui/icon';
import { ICONS } from '../ui/icons';

type Plugin = { id: string; title: string; icon: string; place: 'side' | 'sub'; order: number; url: string };

function PluginView(props: { p: Plugin }) {
  let web: WebViewRef | undefined;
  const tell = () => web?.postMessage(JSON.stringify({ type: 'context', composition: composition(), asset: asset(), playhead: playhead(), theme: mode() }));
  effect(tell);
  return (
    <WebView
      ref={(r) => (web = r)}
      src={`${server()}${props.p.url}`}
      onLoad={tell}
      onMessage={(e) => {
        const m = JSON.parse(e.data) as { type: string; t?: number; to?: number; kind?: 'composition' | 'asset'; name?: string };
        if (m.type === 'seek' && m.t !== undefined) {
          playing.set(false);
          playhead.set(m.t);
        } else if (m.type === 'open' && m.kind && m.name) openTab({ kind: m.kind, name: m.name });
        else if (m.type === 'quote' && m.t !== undefined && composition())
          quote({ kind: 'moment', composition: composition()!, t: m.t, ...(m.to !== undefined ? { to: m.to } : {}) });
      }}
      class="flex-1"
      testID={`plugin-${props.p.id}`}
    />
  );
}

/** Registers the project's plugins as panels (replacing a built-in with the same id). */
export async function loadPlugins() {
  for (const p of await op<Plugin[]>('list_plugins').catch(() => [] as Plugin[]))
    registerPanel({
      id: p.id,
      title: p.title,
      icon: (p.icon in ICONS ? p.icon : 'puzzle') as IconName,
      place: p.place,
      order: p.order,
      source: 'plugin',
      render: () => <PluginView p={p} />,
    });
}
