// What just happened, over the bottom of the window. A notice (`tell`: 撤回了…, 引用了…) shows for a moment with one
// step on from it, or until it is closed when it must be read; an error (`tellError`) stays above it until it is closed, with the error to copy and the log to
// download for a report.
import { Clipboard, createMotion, effect, Image, signal, Text, token, untracked, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { notice } from '../store';
import { errorNotice, errorReport, type ErrorNotice } from '../error-notice';
import { here } from '../scope';
import { Icon, type IconName } from '../ui/icon';
import { Hint } from '../ui/button';
import { SPRING } from '../ui/motion';
import { packLog } from './diagnostics';
import { exportSuccess, reveal } from './export-delivery';
import { size } from './imports';
import { opening } from './projects';
import { LinearProgress } from '../ui/progress';
import { windowSize } from '../ui/panel';
import mark from '../art/moga-mark.svg';

/** The snack bar's widest, so a long message wraps rather than running off the window. */
const SNACK_MAX = 720;
/** The widest a pill is here: SNACK_MAX, or the window less its margins (a phone). */
const snackMax = () => Math.min(SNACK_MAX, Math.max(0, windowSize().width - 48));
/** How long a button says it is done (已复制) before it reads as itself again. */
const DONE_MS = 2000;
const LABEL = 'text-(length:--type-label-large) leading-(--type-label-large-line)';

/** Keeps what `shown` last held while it leaves: grows in on the spatial spring, fades out on the fast effects spring. */
function useSnack<T>(shown: () => T | null) {
  const kept = signal<T | null>(null);
  const m = createMotion({ initial: { opacity: 0, scale: 0.9, translateY: 12 } });
  // a motion's promise may not settle where frames do not run; the snack bar never waits on it past its length
  const play = (spec: Parameters<typeof m.play>[0]) =>
    Promise.race([m.play(spec), new Promise<{ finished: boolean }>((r) => setTimeout(() => r({ finished: true }), 400))]);
  effect(() => {
    const n = shown();
    if (n) {
      kept.set(n);
      void play({ keyframes: { opacity: [0, 1], scale: [0.9, 1], translateY: [12, 0] }, spring: SPRING.spatial });
    } else if (untracked(kept)) {
      void play({ keyframes: { opacity: [1, 0], scale: [1, 0.9], translateY: [0, 12] }, spring: SPRING.effectsFast }).then(() => !shown() && kept.set(null));
    }
  });
  return { kept, style: m.style };
}

export function Snackbar() {
  return (
    // over what it is laid on, raised cards too (Android draws a shadowed view above later siblings without one)
    <View class="absolute inset-x-0 bottom-(--space-6) items-center gap-(--space-3) px-(--space-6)" style={{ pointerEvents: 'box-none', zIndex: 10 }}>
      <ErrorSnack />
      <ExportSnack />
      <OpeningSnack />
      <NoticeSnack />
    </View>
  );
}

function ExportSnack() {
  const { kept, style } = useSnack(exportSuccess);
  return (
    <If when={kept()}>
      <View
        class="min-h-12 flex-row items-center gap-(--space-3) rounded-(--radius-xl) bg-good py-(--space-2) pr-(--space-2) pl-(--space-4) shadow-lg"
        style={{ ...style, maxWidth: snackMax() }}
        testID="export-success"
      >
        <Icon name="check" size={20} tone="good-foreground" />
        <Text class={`shrink ${LABEL} text-good-foreground`} testID="export-success-text">
          {kept()!.text}
        </Text>
        <If when={kept()!.path}>
          <Press
            class="h-10 justify-center px-(--space-2)"
            accessibilityLabel={tr('export.show')}
            testID="export-success-show"
            onPress={() => void reveal(kept()!.path!)}
          >
            <Text class={`${LABEL} font-semibold text-good-foreground`}>{tr('export.show')}</Text>
          </Press>
        </If>
        <Press
          class="h-10 w-10 items-center justify-center"
          accessibilityLabel={tr('diagnostics.notice_close')}
          tooltip={<Hint>{tr('diagnostics.notice_close')}</Hint>}
          onPress={() => exportSuccess.set(null)}
          testID="export-success-close"
        >
          <Icon name="x" size={20} tone="good-foreground" />
        </Press>
      </View>
    </If>
  );
}

/** A tertiary-container pill (like the videos' step chip) with the mark, the words and one step on. */
function NoticeSnack() {
  const { kept, style } = useSnack(notice);
  const n = () => kept();
  return (
    <If when={n()}>
      <View
        class={`min-h-12 flex-row items-center gap-(--space-3) rounded-(--radius-full) bg-tertiary-container py-(--space-2) pl-(--space-4) shadow-lg ${n()!.action || n()!.stays ? 'pr-(--space-2)' : 'pr-(--space-5)'}`}
        // a long message (an import's why) wraps to two lines inside the window, never under its action
        style={{ ...style, maxWidth: snackMax() }}
        testID="notice"
      >
        <Image src={mark} style={{ width: 20, height: 20, tintColor: token('on-tertiary-container') }} />
        <Text class={`line-clamp-2 shrink ${LABEL} font-medium text-on-tertiary-container`} testID="notice-text">
          {n()!.text}
        </Text>
        <If when={n()!.action}>
          <Press
            onPress={() => {
              const a = n()?.action;
              notice.set(null);
              a?.run();
            }}
            class="h-10 justify-center rounded-(--radius-full) bg-on-tertiary-container px-(--space-4) hover:bg-on-tertiary-container/90"
            accessibilityLabel={n()!.action!.label}
            testID="notice-action"
          >
            <Text class={`${LABEL} font-semibold text-tertiary-container`}>{n()!.action!.label}</Text>
          </Press>
        </If>
        <If when={n()!.stays}>
          <Press
            onPress={() => {
              const closed = n()?.closed;
              notice.set(null);
              closed?.();
            }}
            class="h-10 w-10 items-center justify-center rounded-(--radius-full) hover:bg-on-tertiary-container/10 active:bg-on-tertiary-container/20"
            accessibilityLabel={tr('diagnostics.notice_close')}
            tooltip={<Hint>{tr('diagnostics.notice_close')}</Hint>}
            testID="notice-close"
          >
            <Icon name="x" size={20} tone="on-tertiary-container" />
          </Press>
        </If>
      </View>
    </If>
  );
}

/** How wide the opening pill stays, so its bar does not jump as the bytes' words change. */
const OPENING_WIDTH = 400;

/** A project a link opens, while it comes: a card over the bottom of the window (on a surface, so the bar's track
 * shows) with what it is and a bar of its bytes, then of setting it up; it goes once the project is open (or an error
 * says why it did not). */
function OpeningSnack() {
  const { kept, style } = useSnack(opening);
  const o = () => kept()!;
  const value = () => (o().phase === 'downloading' && o().total ? Math.min(1, o().done / o().total) : null);
  const detail = () => {
    const x = o();
    if (x.phase === 'opening') return tr('projects.link_unpacking');
    if (!x.total) return tr('projects.link_downloaded', { done: size(x.done) });
    return tr('imports.downloading', {
      done: size(x.done),
      size: size(x.total),
      pct: Math.floor(value()! * 100),
    });
  };
  return (
    <If when={kept()}>
      <View
        class="flex-row items-center gap-(--space-3) rounded-(--radius-xl) bg-surface-container-high py-(--space-3) pr-(--space-5) pl-(--space-4) shadow-lg"
        style={{ ...style, width: OPENING_WIDTH, maxWidth: '100%' }}
        accessibilityLabel={detail()}
        testID="opening"
      >
        <Image src={mark} style={{ width: 20, height: 20, tintColor: token('primary') }} />
        <View class="shrink grow gap-(--space-1)">
          <Text class={`line-clamp-1 ${LABEL} font-medium text-foreground`} testID="opening-text">
            {o().name ? tr('projects.link_opening', { name: o().name }) : tr('projects.link_opening_unnamed')}
          </Text>
          <LinearProgress value={value} testID="opening-bar" />
          <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground tabular-nums" testID="opening-detail">
            {detail()}
          </Text>
        </View>
      </View>
    </If>
  );
}

type Step = 'idle' | 'busy' | 'done' | 'failed';

/** The notice's pill in the error's colours, until it is closed: what went wrong and its reference, then 复制报错, 下载诊断 and ✕. */
function ErrorSnack() {
  const { kept, style } = useSnack(errorNotice);
  // each button's step, for the error it was taken on: a new error starts its buttons afresh
  const copyOn = signal<{ n: ErrorNotice | null; s: Step }>({ n: null, s: 'idle' });
  const saveOn = signal<{ n: ErrorNotice | null; s: Step }>({ n: null, s: 'idle' });
  const stepOf = (on: typeof copyOn) => () => (on().n === errorNotice() ? on().s : 'idle');
  const copy = Object.assign(stepOf(copyOn), { set: (s: Step) => copyOn.set({ n: untracked(errorNotice), s }) });
  const save = Object.assign(stepOf(saveOn), { set: (s: Step) => saveOn.set({ n: untracked(errorNotice), s }) });
  const timers: Record<'copy' | 'save', ReturnType<typeof setTimeout> | undefined> = { copy: undefined, save: undefined };
  const settle = (which: 'copy' | 'save', s: Step) => {
    (which === 'copy' ? copy : save).set(s);
    clearTimeout(timers[which]);
    timers[which] = setTimeout(() => (which === 'copy' ? copy : save).set('idle'), DONE_MS);
  };
  const doCopy = (n: ErrorNotice) =>
    void Clipboard.writeText(errorReport(n)).then(
      (r) => settle('copy', r === 'failed' ? 'failed' : 'done'),
      () => settle('copy', 'failed'),
    );
  const doSave = async (n: ErrorNotice) => {
    const w = here();
    save.set('busy');
    try {
      const saved = await packLog(n.ref);
      w.run(() => settle('save', saved ? 'done' : 'idle'));
    } catch {
      w.run(() => settle('save', 'failed'));
    }
  };
  const n = () => kept();
  return (
    <If when={n()}>
      <View
        class="min-h-12 flex-row items-center gap-(--space-3) rounded-(--radius-full) bg-bad py-(--space-2) pr-(--space-2) pl-(--space-4) shadow-lg"
        // the notice's pill in the error's colours: a long error wraps to two lines, never under its buttons
        style={{ ...style, maxWidth: snackMax() }}
        testID="error-notice"
      >
        <Icon name="circle-exclamation-point" size={20} tone="bad-foreground" />
        <Text class={`line-clamp-2 shrink ${LABEL} font-medium text-bad-foreground`} testID="error-notice-text">
          {n()!.text}
        </Text>
        <Text class={`${LABEL} text-bad-foreground opacity-70 tabular-nums`} testID="error-notice-ref">
          {n()!.ref}
        </Text>
        <View class="flex-row items-center gap-(--space-1)">
          <Action
            icon={copy() === 'done' ? 'check' : 'copy'}
            label={tr(copy() === 'done' ? 'diagnostics.notice_copied' : copy() === 'failed' ? 'diagnostics.notice_copy_failed' : 'diagnostics.notice_copy')}
            onPress={() => doCopy(n()!)}
            testID="error-notice-copy"
          />
          <Action
            icon={save() === 'done' ? 'check' : 'download'}
            label={tr(
              save() === 'busy'
                ? 'diagnostics.exporting'
                : save() === 'done'
                  ? 'diagnostics.notice_saved'
                  : save() === 'failed'
                    ? 'diagnostics.notice_save_failed'
                    : 'diagnostics.notice_download',
            )}
            disabled={save() === 'busy'}
            onPress={() => void doSave(n()!)}
            testID="error-notice-download"
          />
          <Press
            onPress={() => errorNotice.set(null)}
            class="h-10 w-10 items-center justify-center rounded-(--radius-full) hover:bg-bad-foreground/10 active:bg-bad-foreground/20"
            accessibilityLabel={tr('diagnostics.notice_close')}
            tooltip={<Hint>{tr('diagnostics.notice_close')}</Hint>}
            testID="error-notice-close"
          >
            <Icon name="x" size={20} tone="bad-foreground" />
          </Press>
        </View>
      </View>
    </If>
  );
}

/** A filled button on the error pill, as the notice's action (去看看): the pill's ink as its fill. */
function Action(props: { icon: IconName; label: string; disabled?: boolean; onPress: () => void; testID: string }) {
  return (
    <Press
      onPress={props.onPress}
      disabled={props.disabled}
      class="h-10 flex-row items-center gap-(--space-2) rounded-(--radius-full) bg-bad-foreground px-(--space-4) hover:bg-bad-foreground/90 active:bg-bad-foreground/80 disabled:opacity-60"
      accessibilityLabel={props.label}
      testID={props.testID}
    >
      <Icon name={props.icon} size={16} tone="bad" />
      <Text class={`${LABEL} font-semibold text-bad`}>{props.label}</Text>
    </Press>
  );
}
