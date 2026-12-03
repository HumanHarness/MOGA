// What just happened, over the bottom of the window. A notice (`tell`: 撤回了…, 引用了…) shows for a moment with one
// step on from it; an error (`tellError`) stays above it until it is closed, with the error to copy and the log to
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
import mark from '../art/moga-mark.svg';

/** The snack bar's widest, so a long message wraps rather than running off the window. */
const SNACK_MAX = 720;
/** An error's card: wide enough for a sentence and its three buttons, narrower than a notice can grow. */
const ERROR_MAX = 560;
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
    <View class="absolute inset-x-0 bottom-(--space-6) items-center gap-(--space-3) px-(--space-6)" style={{ pointerEvents: 'box-none' }}>
      <ErrorSnack />
      <NoticeSnack />
    </View>
  );
}

/** A tertiary-container pill (like the videos' step chip) with the mark, the words and one step on. */
function NoticeSnack() {
  const { kept, style } = useSnack(notice);
  const n = () => kept();
  return (
    <If when={n()}>
      <View
        class={`min-h-12 flex-row items-center gap-(--space-3) rounded-(--radius-full) bg-tertiary-container py-(--space-2) pl-(--space-4) shadow-lg ${n()!.action ? 'pr-(--space-2)' : 'pr-(--space-5)'}`}
        // a long message (an import's why) wraps to two lines inside the window, never under its action
        style={{ ...style, maxWidth: SNACK_MAX }}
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
      </View>
    </If>
  );
}

type Step = 'idle' | 'busy' | 'done' | 'failed';

/** An error on the error container until it is closed: what went wrong and its reference, then 复制报错 and 下载诊断. */
function ErrorSnack() {
  const { kept, style } = useSnack(errorNotice);
  const copy = signal<Step>('idle');
  const save = signal<Step>('idle');
  const timers: Record<'copy' | 'save', ReturnType<typeof setTimeout> | undefined> = { copy: undefined, save: undefined };
  const settle = (which: 'copy' | 'save', s: Step) => {
    (which === 'copy' ? copy : save).set(s);
    clearTimeout(timers[which]);
    timers[which] = setTimeout(() => (which === 'copy' ? copy : save).set('idle'), DONE_MS);
  };
  // a new error starts its buttons afresh
  effect(() => {
    errorNotice();
    copy.set('idle');
    save.set('idle');
  });
  const doCopy = (n: ErrorNotice) =>
    void Clipboard.writeText(errorReport(n)).then(
      (r) => settle('copy', r === 'failed' ? 'failed' : 'done'),
      () => settle('copy', 'failed'),
    );
  const doSave = async (n: ErrorNotice) => {
    const w = here();
    save.set('busy');
    try {
      await packLog(n.ref);
      w.run(() => settle('save', 'done'));
    } catch {
      w.run(() => settle('save', 'failed'));
    }
  };
  const n = () => kept();
  return (
    <If when={n()}>
      <View
        class="w-full gap-(--space-2) rounded-(--radius-lg) bg-bad py-(--space-3) pr-(--space-3) pl-(--space-5) shadow-lg"
        style={{ ...style, maxWidth: ERROR_MAX }}
        testID="error-notice"
      >
        <View class="flex-row items-start gap-(--space-3)">
          <View class="pt-(--space-3)">
            <Icon name="circle-exclamation-point" size={20} tone="bad-foreground" />
          </View>
          <View class="flex-1 gap-(--space-1) py-(--space-3)">
            <Text class={`line-clamp-4 ${LABEL} font-medium text-bad-foreground`} testID="error-notice-text">
              {n()!.text}
            </Text>
            <Text
              class="text-(length:--type-body-small) leading-(--type-body-small-line) text-bad-foreground opacity-80 tabular-nums"
              testID="error-notice-ref"
            >
              {n()!.ref}
            </Text>
          </View>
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
        <View class="flex-row flex-wrap justify-end gap-(--space-2)">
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
        </View>
      </View>
    </If>
  );
}

/** A text button on the error container, its icon and label in the container's ink. */
function Action(props: { icon: IconName; label: string; disabled?: boolean; onPress: () => void; testID: string }) {
  return (
    <Press
      onPress={props.onPress}
      disabled={props.disabled}
      class="h-10 flex-row items-center gap-(--space-3) rounded-(--radius-full) px-(--space-4) hover:bg-bad-foreground/10 active:bg-bad-foreground/20 disabled:opacity-60"
      accessibilityLabel={props.label}
      testID={props.testID}
    >
      <Icon name={props.icon} size={18} tone="bad-foreground" />
      <Text class={`${LABEL} font-semibold text-bad-foreground`}>{props.label}</Text>
    </Press>
  );
}
