// A view an extension draws itself (docs/decisions/tool-panels.md, "Views"): its own NSH app in a sandbox, nested here by
// the native side (studio/ext/moga-native/src/extension.rs). What its code asks for goes to the server, which holds it to
// what the person let the extension do; nothing of it runs in the Studio's own code.
//
// A new version loads hidden beside the one that shows and takes its place once it drew itself and the server agreed.
import { cleanup, nativeComponent, platform, signal, Text, untracked, View, type NativeComponentRef } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { ViewLoad, ViewShown } from '../../core/view-rpc.ts';
import { rpc } from '../api';
import { here } from '../scope';
import { mode, playhead } from '../store';
import theme from '../theme.json';
import { Button } from '../ui/button';
import { picked } from './tsx-pick';
import { tsxOpen } from './tsx-open';
import { tsxPick } from './tsx-picked';

const hint = 'text-muted-foreground text-(length:--type-body-small) leading-(--type-body-small-line)';
const supported = platform.os === 'macos';
const THEME = JSON.stringify(theme);
/** How long a version has to draw itself. */
const START_MS = 5000;
/** How often it is asked whether it still runs, and how many times it may not answer. */
const ALIVE_MS = 3000;
const SILENT = 2;

type Call = { n: number; id: number; data: { ready?: true; failed?: string; alive?: true; operation?: string; input?: Record<string, unknown> } | null };
const makeNative = () =>
  nativeComponent<{ dark: boolean; theme: string; load: ViewLoad | null }, { call: Call; failed: { n: number; message: string } }>('moga/extension', {
    props: ['dark', 'theme', 'load'],
    events: ['call', 'failed'],
  });
let made: ReturnType<typeof makeNative> | null = null;
const Native = (props: Parameters<ReturnType<typeof makeNative>>[0]) => (made ??= makeNative())(props);

/** The open views, by session: each takes what the server says of it by itself (live.ts), its code saved or its access ended. */
const views = new Map<string, (v: ViewShown) => void>();
export const heardView = (v: ViewShown) => views.get(v.session)?.(v);

export function ExtensionView(props: { extension: string; view: string }) {
  const w = here();
  const shown = signal<ViewShown | null>(null);
  const failed = signal('');
  /** The version the native side has, set once for each. */
  const load = signal<ViewLoad | null>(null);
  const ended = signal(false);
  let native: NativeComponentRef | undefined;
  let session = '';
  let gone = false;
  /** The version that shows, the last one handed over, and what that one asked before it showed. */
  let runs = 0;
  let given = 0;
  let early: Call[] = [];
  let late: ReturnType<typeof setTimeout> | undefined;
  let silent = 0;
  /** The last version the server was told of. */
  let told = 0;

  /** What the server said, unless something newer was heard; a version it hands over is loaded once. */
  const take = (v: ViewShown) => {
    const had = untracked(shown);
    if (gone || (had?.session === v.session && had.seq > v.seq)) return;
    shown.set(v);
    const next = v.load;
    // after one that failed, the version before it goes on as it is
    if (!next || next.n <= given) return;
    given = next.n;
    early = [];
    clearTimeout(late);
    late = setTimeout(() => w.run(() => settle(next.n, 'failed', tr('toolpad.view_no_start'))), START_MS);
    load.set(next);
  };
  const context = () => {
    const path = tsxOpen()?.path ?? null;
    return { path, element: path && picked(tsxPick()), playhead: playhead(), theme: mode() };
  };
  const send = (data: object) => native?.command('send', { name: 'moga', data });

  const run = (c: Call) => {
    const answer = (a: object) => w.run(() => native?.command('answer', { n: c.n, id: c.id, ...a }));
    const operation = String(c.data?.operation ?? '');
    rpc('view_call', { session, n: c.n, operation, input: c.data?.input ?? {} }, w).then(
      (r) => answer({ value: r.value ?? null }),
      (e: Error) => answer({ error: e.message }),
    );
  };
  const settle = (n: number, kind: 'ready' | 'failed', detail?: string) => {
    if (n !== given || n === told) return;
    told = n;
    clearTimeout(late);
    const waiting = early;
    early = [];
    void rpc('view_event', { session, n, kind, ...(detail ? { detail: detail.slice(0, 2000) } : {}) }, w).then(
      (r) =>
        w.run(() => {
          if (gone) return;
          take(r.shown);
          native?.command(r.show ? 'show' : 'drop', { n });
          if (!r.show) return;
          runs = n;
          silent = 0;
          ended.set(false);
          send(untracked(context));
          for (const c of [...waiting, ...early]) run(c);
          early = [];
        }),
      (e: Error) => w.run(() => failed.set(e.message)),
    );
  };
  const asked = (c: Call) => {
    const { ready, failed: why, alive } = c.data ?? {};
    if (ready || why || alive) {
      native?.command('answer', { n: c.n, id: c.id, value: null });
      if (c.n === runs) silent = 0;
      if (!alive) settle(c.n, ready ? 'ready' : 'failed', why);
      return;
    }
    if (c.n === runs) run(c);
    else if (c.n === given) early.push(c);
  };

  const open = () => {
    void rpc('open_view', { extension: props.extension, view: props.view }, w).then(
      (s) =>
        w.run(() => {
          if (gone) return void rpc('close_view', { session: s.session }, w);
          views.delete(session);
          session = s.session;
          runs = given = told = 0;
          failed.set('');
          ended.set(false);
          views.set(session, take);
          take(s);
        }),
      (e: Error) => w.run(() => failed.set(e.message)),
    );
  };
  const alive = setInterval(() => {
    if (!runs || untracked(ended)) return;
    if (++silent > SILENT) return w.run(() => ended.set(true));
    native?.command('send', { name: 'moga-alive', data: null });
  }, ALIVE_MS);
  cleanup(() => {
    gone = true;
    clearInterval(alive);
    clearTimeout(late);
    views.delete(session);
    if (session) void rpc('close_view', { session }, w).catch(() => {});
  });
  if (supported) open();

  const notice = () => (ended() ? ({ code: 'stopped' } as const) : shown()?.notice);
  return (
    <View testID="extension-view" class="flex-1 gap-(--space-3)">
      <If when={!supported || failed()}>
        <Text class={`p-(--space-3) ${hint}`}>{supported ? failed() : tr('toolpad.view_mac_only')}</Text>
      </If>
      <If when={notice()}>
        {(n) => (
          <View class="gap-(--space-1) px-(--space-3)" testID={'extension-notice-' + n().code}>
            <Text class={hint}>{tr(`toolpad.notice_${n().code}`)}</Text>
            <If when={(n() as { detail?: string }).detail}>{(d) => <Text class={hint}>{d()}</Text>}</If>
            <If when={ended() || shown()?.state === 'stopped'}>
              <View class="flex-row">
                <Button size="sm" variant="tonal" label={tr('toolpad.reopen')} onPress={open} testID="extension-reopen" />
              </View>
            </If>
          </View>
        )}
      </If>
      {/* where the person is, sent as it changes */}
      <Each of={[context()]} key={(c) => JSON.stringify(c)}>
        {(c) => <Tell context={c()} send={send} />}
      </Each>
      <If when={supported && shown()?.state === 'on'}>
        <Native
          ref={(r: NativeComponentRef) => (native = r)}
          class="flex-1"
          focusable
          // a press lands in the extension's own views; with a handler here nsh/test can make one
          onPress={() => {}}
          accessibilityLabel={shown()?.title ?? ''}
          testID="extension-canvas"
          dark={mode() === 'dark'}
          theme={THEME}
          load={load()}
          onCall={(c) => w.run(() => asked(c))}
          onFailed={(f) => w.run(() => settle(f.n, 'failed', f.message))}
        />
      </If>
    </View>
  );
}

/** Sends where the person is as it is mounted, and draws nothing. */
function Tell(props: { context: object; send: (c: object) => void }) {
  props.send(props.context);
  return <View class="absolute" />;
}
