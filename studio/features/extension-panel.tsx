// The panels of extensions enabled in this project (docs/decisions/tool-panels.md). The extension's code never runs here: the
// server runs it and answers a description, which is drawn with the Studio's own controls. What is held under the hand goes
// through the held-value module, as any other value does; the server writes the take when the panel commits it.
import { cleanup, keymap, signal, Text, View, type GestureResponderEvent, type ViewRef } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { PanelEvent, PanelReply, PanelShown } from '../../core/panel-rpc.ts';
import type { PanelNode } from '../../core/panel-view.ts';
import { rpc } from '../api';
import { hide, panels, registerPanel, unregisterPanel } from '../panels';
import { here, scoped } from '../scope';
import { mode, playhead } from '../store';
import { Button } from '../ui/button';
import { PRECISE } from '../ui/cursors';
import { NumberField, Slider } from '../ui/scrub';
import { Picker } from '../ui/select';
import { inContent } from '../ui/zoom';
import { PadHandle } from './control-surface';
import { held } from './held-stage';
import { heldInputs } from './held-tool';
import { handDraft } from './hand-draft';
import { eventQueue } from './panel-events';
import { viewOnlyNow } from './read-only';
import { tsxOpen } from './tsx-open';
import type { TsxPick } from './tsx-pick';
import { tsxPick } from './tsx-picked';

type Values = NonNullable<PanelReply['preview']>;
const PREFIX = 'extension:';
const hint = 'text-muted-foreground text-(length:--type-body-small) leading-(--type-body-small-line)';

/** The rail has a switch for each panel of each extension that is on here, and for no other. */
export async function loadExtensionPanels() {
  const w = here();
  const list = await rpc('extensions', {}, w).catch(() => null);
  if (!list) return;
  w.run(() => {
    const on = list.extensions.filter((e) => e.state === 'on' || e.state === 'waiting').flatMap((e) => e.panels.map((p) => ({ extension: e.id, ...p })));
    const ids = new Set(on.map((p) => PREFIX + p.extension + '/' + p.id));
    for (const p of panels())
      if (p.id.startsWith(PREFIX) && !ids.has(p.id)) {
        hide(p.id);
        unregisterPanel(p.id);
      }
    for (const p of on) {
      const id = PREFIX + p.extension + '/' + p.id;
      if (panels().find((x) => x.id === id)?.title === p.title) continue;
      registerPanel({ id, title: p.title, icon: 'puzzle', place: 'side', order: 51, render: () => <ExtensionPanel extension={p.extension} panel={p.id} /> });
    }
  });
}

/** A panel that changed by itself, as the server says it (live.ts): its code was saved, or its access ended. */
const heard = scoped<Record<string, PanelShown>>({});
export const heardPanel = (p: PanelShown) => heard.set({ ...heard(), [p.session]: p });

/** The element picked, as a composition's edits name it. */
const picked = (p: TsxPick) => (p.kind === 'layer' ? p.layer : p.kind === 'node' ? `${p.layer}/${p.node}` : null);

function ExtensionPanel(props: { extension: string; panel: string }) {
  const w = here();
  const hand = held(w);
  const answered = signal<PanelShown | null>(null);
  const failed = signal('');
  /** The panel as it is now: the newer of what was answered and what was heard. */
  const shown = () => {
    const a = answered();
    const h = a && heard()[a.session];
    return h && h.seq > a.seq ? h : a;
  };
  let session = '';
  const key = `panel:${props.extension}/${props.panel}`;
  let settle: ((wrote: boolean) => void) | undefined;
  const adapter = heldInputs<Values>(
    key,
    (v) => v,
    () => {},
    () => new Promise<boolean>((done) => (settle = done)),
  );
  const events = eventQueue(async (event) => {
    // let go: the stage keeps what is held until it has loaded what this event writes
    const writing = (event.kind === 'end' || event.kind === 'press') && hand.holding() === key;
    if (writing) void hand.commit(key);
    let r: PanelReply | null = null;
    try {
      r = await rpc('panel_event', { session, event: event as never }, w);
    } finally {
      const done = settle;
      settle = undefined;
      w.run(() => {
        done?.(!!r?.wrote);
        if (!r || w.closed) return hand.cancel(key);
        answered.set(r.shown);
        if (r.preview) hand.hold(adapter, r.preview);
        else if (!writing) hand.cancel(key);
      });
    }
  });
  const open = () => {
    void rpc('open_panel', { extension: props.extension, panel: props.panel, theme: mode() }, w).then(
      (s) =>
        w.run(() => {
          if (gone) return void rpc('close_panel', { session: s.session }, w);
          session = s.session;
          failed.set('');
          answered.set(s);
        }),
      (e: Error) => w.run(() => failed.set(e.message)),
    );
  };
  let gone = false;
  cleanup(() => {
    gone = true;
    events.stop();
    w.run(() => hand.cancel(key));
    if (session) void rpc('close_panel', { session }, w).catch(() => {});
  });
  open();

  return (
    <View testID="extension-panel" class="flex-1 gap-(--space-3) p-(--space-3)">
      <If when={shown()} else={<Text class={hint}>{failed()}</Text>}>
        <>
          {/* what the host is told when it changes: each is keyed by it, so it is sent once for each change */}
          <Each of={[{ path: tsxOpen()?.path ?? null, element: viewOnlyNow() ? null : picked(tsxPick()) }]} key={(b) => JSON.stringify([shown()?.session, b])}>
            {(b) => <Tell event={{ kind: 'bind', path: b().element && b().path, element: b().path && b().element }} push={events.push} />}
          </Each>
          <Each of={[mode()]} key={(m) => m}>
            {(m) => <Tell event={{ kind: 'theme', theme: m() }} push={events.push} />}
          </Each>
          <If when={shown()?.usesPlayhead}>
            <Each of={[playhead()]} key={(t) => String(t)}>
              {(t) => <Tell event={{ kind: 'playhead', t: t() }} push={events.push} />}
            </Each>
          </If>
          <Parameters shown={() => shown()!} push={events.push} />
          <If when={shown()?.view}>{(view) => <Node read={view} push={events.push} busy={() => shown()?.state !== 'ready'} />}</If>
          <Notice shown={() => shown()!} reopen={open} />
          <If when={shown()?.take && shown()?.state === 'ready'}>
            <View class="flex-row gap-(--space-2)">
              <Button size="sm" variant="tonal" label={tr('toolpad.remap')} onPress={() => events.push({ kind: 'remap' })} testID="extension-remap" />
              <Button size="sm" variant="text" label={tr('toolpad.forget')} onPress={() => events.push({ kind: 'forget' })} testID="extension-forget" />
            </View>
          </If>
        </>
      </If>
    </View>
  );
}

type Push = (e: PanelEvent) => Promise<void>;

/** Sends its event as it is mounted, and draws nothing. */
function Tell(props: { event: PanelEvent; push: Push }) {
  void props.push(props.event);
  return <View />;
}

function Notice(props: { shown: () => PanelShown; reopen: () => void }) {
  return (
    <If when={props.shown().notice}>
      {(n) => (
        <View class="gap-(--space-1)" testID={'extension-notice-' + n().code}>
          <Text class={hint}>{tr(`toolpad.notice_${n().code}`)}</Text>
          <If when={n().detail}>
            <Text class={hint}>{n().detail}</Text>
          </If>
          <If when={props.shown().state === 'stopped'}>
            <View class="flex-row">
              <Button size="sm" variant="tonal" label={tr('toolpad.reopen')} onPress={props.reopen} testID="extension-reopen" />
            </View>
          </If>
        </View>
      )}
    </If>
  );
}

/** Which attribute each parameter is, and its range: the person's to say. */
function Parameters(props: { shown: () => PanelShown; push: Push }) {
  const bound = () => props.shown().bound;
  const pick = (name: string, change: { attr?: string; min?: number; max?: number }) => {
    const b = bound();
    const file = tsxOpen();
    if (!b || !file) return;
    const picks = Object.fromEntries(
      Object.entries(b.params).map(([k, p]) => [k, { ...(p.attr ? { attr: p.attr } : {}), min: p.min, max: p.max, ...(k === name ? change : {}) }]),
    );
    props.push({ kind: 'bind', path: file.path, element: picked(tsxPick()), picks });
  };
  return (
    <If when={bound()} else={<Text class={hint}>{tr('toolpad.select')}</Text>}>
      {(b) => (
        <View class="gap-(--space-2)" testID="extension-parameters">
          <Text class="truncate text-foreground text-(length:--type-label-large) leading-(--type-label-large-line)">
            {b().element.split('/').slice(1).join(' / ')}
          </Text>
          <Each of={Object.entries(b().params)} key={([name]) => name}>
            {(entry) => {
              const p = () => entry()[1];
              const name = entry()[0];
              return (
                <View class="gap-(--space-1)">
                  <View class="flex-row items-center gap-(--space-2)">
                    <Text class={`flex-1 truncate ${hint}`}>{p().label}</Text>
                    <Picker
                      size="sm"
                      align="end"
                      label={p().label}
                      items={b().attrs.map((a) => ({ value: a, title: a }))}
                      value={p().attr}
                      placeholder="—"
                      onChange={(attr) => pick(name, { attr })}
                      testID={'extension-attr-' + name}
                    />
                  </View>
                  <If when={!p().why} else={<Text class={hint}>{tr(`toolpad.why_${p().why!}`)}</Text>}>
                    <View class="flex-row items-center justify-end gap-(--space-2)">
                      <Bound label={p().label + ' min'} value={p().min} onEnd={(min) => min < p().max && pick(name, { min })} />
                      <Text class={hint}>–</Text>
                      <Bound label={p().label + ' max'} value={p().max} onEnd={(max) => max > p().min && pick(name, { max })} />
                    </View>
                  </If>
                </View>
              );
            }}
          </Each>
        </View>
      )}
    </If>
  );
}

function Bound(props: { label: string; value: number; onEnd: (v: number) => void }) {
  return (
    <NumberField
      label={props.label}
      value={props.value}
      min={-1e6}
      max={1e6}
      step={1}
      decimals={3}
      onSet={props.onEnd}
      onChange={() => {}}
      onEnd={props.onEnd}
    />
  );
}

function Node(props: { read: () => PanelNode; push: Push; busy: () => boolean }) {
  const n = () => props.read();
  // the kind of control at a place seldom changes, and a drag must not lose the one under it
  return (
    <Each of={[n().type]} key={(t) => t}>
      {(type) => {
        switch (type()) {
          case 'row':
          case 'column':
            return (
              <View class={type() === 'row' ? 'flex-row flex-wrap gap-(--space-2)' : 'gap-(--space-2)'}>
                <Each of={(n() as Kind<'row' | 'column'>).children.map((child, k) => ({ child, k }))} key={(c) => String(c.k)}>
                  {(c) => <Node read={() => c().child} push={props.push} busy={props.busy} />}
                </Each>
              </View>
            );
          case 'text':
            return (
              <Text
                class={
                  (n() as Kind<'text'>).muted
                    ? `tabular-nums ${hint}`
                    : 'tabular-nums text-foreground text-(length:--type-body-medium) leading-(--type-body-medium-line)'
                }
              >
                {(n() as Kind<'text'>).text}
              </Text>
            );
          case 'button': {
            const b = () => n() as Kind<'button'>;
            return (
              <Button
                size="sm"
                variant="tonal"
                label={b().label}
                disabled={b().disabled || props.busy()}
                onPress={() => props.push({ kind: 'press', control: b().id })}
                testID={'extension-button-' + b().id}
              />
            );
          }
          case 'slider':
            return <PanelSlider read={() => n() as Kind<'slider'>} push={props.push} />;
          case 'pad':
            return <PanelPad read={() => n() as Kind<'pad'>} push={props.push} />;
        }
      }}
    </Each>
  );
}
type Kind<T extends PanelNode['type']> = Extract<PanelNode, { type: T }>;

function PanelSlider(props: { read: () => Kind<'slider'>; push: Push }) {
  const n = () => props.read();
  const at = signal<number | null>(null);
  const hand = handDraft(at.set);
  let from = 0;
  const move = (value: number) => {
    const first = hand.move(value);
    if (first) from = performance.now();
    void props.push({ kind: 'input', control: n().id, first, value, ms: Math.round(performance.now() - from) });
  };
  return (
    <View class="gap-(--space-1)">
      <Text class={hint}>{n().label}</Text>
      <Slider
        label={n().label}
        min={n().min}
        max={n().max}
        step={n().step}
        value={at() ?? n().value}
        readOnly={n().disabled}
        onChange={move}
        onEnd={(v) => {
          move(v);
          hand.release(props.push({ kind: 'end', control: n().id }));
        }}
        testID={'extension-slider-' + n().id}
      />
    </View>
  );
}

/** Steps across a pad for one press of an arrow key. */
const KEY_STEP = 1 / 24;
const ARROWS: Record<string, [number, number]> = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };

function PanelPad(props: { read: () => Kind<'pad'>; push: Push }) {
  const n = () => props.read();
  const width = signal(0);
  const height = signal(0);
  /** Where the hand has it, until the panel has answered its letting go. */
  const at = signal<{ x: number; y: number } | null>(null);
  const hand = handDraft(at.set);
  const active = signal(false);
  let view: ViewRef | undefined;
  let press: { x: number; y: number; pageX: number; pageY: number; from: number } | null = null;
  let keys = 0;
  const unit = (v: number) => Math.min(1, Math.max(0, v));
  const sample = (x: number, y: number, ms: number, m: { shift: boolean; alt: boolean }, first: boolean) => {
    hand.move({ x: unit(x), y: unit(y) });
    active.set(true);
    void props.push({
      kind: 'input',
      control: n().id,
      first,
      samples: [{ ms: Math.max(0, Math.round(ms)), x: unit(x), y: unit(y), shift: m.shift, alt: m.alt }],
    });
  };
  const over = (kind: 'end' | 'cancel') => {
    if (!hand.held()) return;
    press = null;
    keys = 0;
    active.set(false);
    hand.release(props.push({ kind, control: n().id }));
  };
  function grant(e: GestureResponderEvent) {
    if (!width() || !height()) return;
    over('cancel');
    view?.focus();
    const p = inContent(e);
    press = { x: e.locationX / width(), y: e.locationY / height(), pageX: p.pageX, pageY: p.pageY, from: e.timestamp };
    sample(press.x, press.y, 0, e.modifiers, true);
  }
  function move(e: GestureResponderEvent) {
    if (!press) return;
    const p = inContent(e);
    sample(press.x + (p.pageX - press.pageX) / width(), press.y + (p.pageY - press.pageY) / height(), e.timestamp - press.from, e.modifiers, false);
  }
  function step(d: [number, number], shift: boolean) {
    if (press || n().disabled) return;
    const first = !keys;
    if (first) keys = performance.now();
    const p = at() ?? n();
    sample(p.x + d[0] * KEY_STEP, p.y + d[1] * KEY_STEP, first ? 0 : performance.now() - keys, { shift, alt: false }, first);
  }
  /** While it has the focus its keys are its own, before the app's shortcuts: the arrows steer, Enter writes, Escape drops. */
  let unbind: (() => void) | undefined;
  const focused = () => {
    unbind?.();
    const arrows = Object.entries(ARROWS).flatMap(([k, d]) => [
      [k, () => step(d, false)],
      ['shift+' + k, () => step(d, true)],
    ]);
    unbind = keymap.bind({ ...Object.fromEntries(arrows), enter: () => keys && over('end'), escape: () => over('cancel') }, { forFocus: true, repeat: true });
  };
  const blurred = () => {
    unbind?.();
    unbind = undefined;
    if (keys) over('cancel');
  };
  cleanup(() => {
    unbind?.();
    over('cancel');
  });
  return (
    <View
      class={`h-60 overflow-hidden rounded-(--radius-lg) bg-surface-container-high focus-visible:bg-surface-container-highest ${n().disabled ? 'opacity-40' : ''}`}
      ref={(r) => (view = r)}
      focusable={!n().disabled}
      onFocus={focused}
      onBlur={blurred}
      accessibilityLabel={n().label}
      testID={'extension-pad-' + n().id}
      style={{ cursor: PRECISE }}
      onLayout={(e) => {
        width.set(e.bounds.size.width);
        height.set(e.bounds.size.height);
      }}
      onStartShouldSetResponder={() => !n().disabled}
      onResponderGrant={grant}
      onResponderMove={move}
      onResponderRelease={(e) => {
        move(e);
        over('end');
      }}
      onTouchCancel={() => over('cancel')}
      onResponderTerminate={() => over('cancel')}
    >
      <PadHandle width={width()} height={height()} x={(at() ?? n()).x} y={(at() ?? n()).y} active={active()} />
    </View>
  );
}
