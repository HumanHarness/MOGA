// A project plugin's panel: its page in a WebView, served by moga serve next to the operations it calls. The Studio
// tells it what is open and where the playhead is; it can ask the Studio to seek, open a tab or quote a moment.
//   Studio → page  { type: "context", composition, asset, playhead, theme }
//   page → Studio  { type: "seek", t } | { type: "open", kind: "composition" | "asset", name } | { type: "quote", t, to? }
import { effect, WebView } from 'nsh';
import { op, base } from '../api';
import { asset, composition, mode, openTab, playhead, playing, quote } from '../store';
import { panels, registerPanel, unregisterPanel } from '../panels';
import { ICONS } from '../ui/icons';
import { bind, here, perScope } from '../scope';
function PluginView(props) {
    let web;
    const tell = () => web?.postMessage(JSON.stringify({ type: 'context', composition: composition(), asset: asset(), playhead: playhead(), theme: mode() }));
    effect(tell);
    return (<WebView ref={(r) => (web = r)} src={`${base()}${props.p.url}`} onLoad={bind(tell)} onMessage={bind((e) => {
            const m = JSON.parse(e.data);
            if (m.type === 'seek' && m.t !== undefined) {
                playing.set(false);
                playhead.set(m.t);
            }
            else if (m.type === 'open' && m.kind && m.name)
                openTab({ kind: m.kind, name: m.name });
            else if (m.type === 'quote' && m.t !== undefined && composition())
                quote({ kind: 'moment', composition: composition(), t: m.t, ...(m.to !== undefined ? { to: m.to } : {}) });
        })} class="flex-1" testID={`plugin-${props.p.id}`}/>);
}
/** Registers the project's plugins as panels (replacing a built-in with the same id). */
// the built-in panels a plugin replaced, put back when the window moves to a project without that plugin
const replaced = perScope(() => new Map());
export async function loadPlugins() {
    const w = here();
    const list = await op('list_plugins').catch(() => []);
    w.run(() => register(list));
}
function register(list) {
    for (const p of panels().filter((x) => x.source === 'plugin')) {
        unregisterPanel(p.id);
        const b = replaced().get(p.id);
        if (b)
            registerPanel(b);
    }
    replaced().clear();
    for (const p of list) {
        const b = panels().find((x) => x.id === p.id && x.source !== 'plugin');
        if (b)
            replaced().set(p.id, b);
        registerPanel({
            id: p.id,
            title: p.title,
            icon: (p.icon in ICONS ? p.icon : 'puzzle'),
            place: p.place,
            order: p.order,
            source: 'plugin',
            render: () => <PluginView p={p}/>,
        });
    }
}
