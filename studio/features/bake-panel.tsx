// Baking expressions into ordinary keys (#2009): from one numeric property row, or from a control for every
// property it drives. Both preview first, write nothing until applied, and show what the preview checked: each
// target's active frames, its keys and its largest error. Changing an option drops the preview, so what is applied
// is always what was shown; the operation refuses it too when the file, its imports or the options changed since.
import { computed, signal, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { op } from '../api';
import { here } from '../scope';
import { playing } from '../store';
import { Button } from '../ui/button';
import { Chip } from '../ui/chip';
import { NumberField } from '../ui/scrub';
import { errorWords } from './error-words';
import { held } from './held-param';
import { viewOnlyNow } from './read-only';
import { editTsx, tsxState } from './tsx-open';

const SMALL = 'text-(length:--type-body-small) leading-(--type-body-small-line)';

export type BakeTarget = { kind: 'control'; path: string; element: string; index: number } | { kind: 'property'; path: string; element: string; attr: string };
type Mode = 'exact' | 'frames' | 'fit';
type Preview = {
  before: string;
  fps: number;
  targets: { element: string; attr: string; keys: number; sampled: number; first: number; maxError: number; worstFrame: number; why?: 'long' | 'missed' }[];
};

/** A starting tolerance in the attribute's own unit: a scale or opacity moves in fractions, a turn in degrees,
 * anything else in pixels. The person changes it before previewing. */
export function startingTolerance(attr: string) {
  if (/^(scale|opacity|alpha)/i.test(attr)) return 0.002;
  if (/rotat|angle|skew/i.test(attr)) return 0.05;
  return 0.25;
}

const fixed = (n: number) => String(+n.toFixed(2));
/** An error in the attribute's unit, short: exact is 0, anything below what a field shows is under it. */
const errorText = (n: number) => (n === 0 ? '0' : n < 0.0001 ? '< 0.0001' : String(+n.toPrecision(2)));

/** The options as the operation takes them. */
function options(target: BakeTarget, mode: Mode, tolerances: Record<string, number>) {
  const base =
    target.kind === 'control'
      ? { path: target.path, element: target.element, control: target.index }
      : { path: target.path, element: target.element, attr: target.attr };
  if (mode === 'frames') return { ...base, perFrame: true };
  if (mode !== 'fit') return base;
  return target.kind === 'control' ? { ...base, tolerances } : { ...base, tolerance: tolerances[target.attr] };
}

export function BakePanel(props: { target: BakeTarget; testID: string; onDone?: () => void }) {
  const w = here(),
    hand = held(w);
  const mode = signal<Mode>('exact');
  const tolerances = signal<Record<string, number>>(props.target.kind === 'property' ? { [props.target.attr]: startingTolerance(props.target.attr) } : {});
  /** The attributes a control drives, from its last preview: each gets its own tolerance. */
  const attrs = signal<string[]>(props.target.kind === 'property' ? [props.target.attr] : []);
  const busy = signal(false),
    error = signal('');
  const plan = signal<{ revision: number; key: string; preview: Preview } | null>(null);
  const key = () => JSON.stringify(options(props.target, mode(), tolerances()));
  const available = () =>
    !busy() &&
    !hand.holding() &&
    !playing() &&
    !viewOnlyNow() &&
    !tsxState().flight &&
    !tsxState().queue.length &&
    tsxState().phase === 'ready' &&
    props.target.path === tsxState().path;
  // A preview stands only for the file and the options it was made with.
  const current = computed(() => {
    const p = plan();
    return p && p.revision === tsxState().revision && p.key === key() ? p.preview : null;
  });
  const name = props.target.kind === 'control' ? 'control_bake_target' : 'expression_bake_target';
  const ask = (input: object) => op<Preview>(name, input, w);
  function choose(next: Mode) {
    mode.set(next);
    error.set('');
  }
  function prepare() {
    if (!available()) return;
    const { revision } = tsxState();
    busy.set(true);
    error.set('');
    void (async () => {
      // A control's attributes are known after its first preview; fit each with its own unit's tolerance.
      if (mode() === 'fit' && props.target.kind === 'control' && !attrs().length) {
        const first = await ask(options(props.target, 'exact', {}));
        const names = [...new Set(first.targets.map((t) => t.attr))];
        w.run(() => {
          attrs.set(names);
          tolerances.set(Object.fromEntries(names.map((a) => [a, tolerances()[a] ?? startingTolerance(a)])));
        });
      }
      const k = key();
      const preview = await ask(JSON.parse(k) as object);
      w.run(() => {
        if (props.target.kind === 'control' && !attrs().length) attrs.set([...new Set(preview.targets.map((t) => t.attr))]);
        plan.set({ revision, key: k, preview });
      });
    })().then(
      () => w.run(() => busy.set(false)),
      (e) =>
        w.run(() => {
          busy.set(false);
          error.set(errorWords(e));
        }),
    );
  }
  function commit() {
    const p = current();
    if (!available() || !p) return;
    const input = { ...(JSON.parse(key()) as object), before: p.before };
    plan.set(null);
    void editTsx(props.target.kind === 'control' ? { bake: input as never } : { bakeExpression: input as never }, w);
    props.onDone?.();
  }
  const total = () => current()?.targets.reduce((n, t) => n + t.keys, 0) ?? 0;
  const window = (p: Preview, t: Preview['targets'][number]) =>
    tr('toolpad.bakeWindow', {
      from: fixed(t.first / p.fps),
      to: fixed((t.first + t.sampled) / p.fps),
      first: t.first,
      last: t.first + t.sampled - 1,
      fps: +p.fps.toFixed(3),
    });
  return (
    <View class="gap-(--space-2)" testID={props.testID}>
      <View class="flex-row flex-wrap gap-(--space-1)">
        <Chip size="sm" label={tr('toolpad.bakeExact')} selected={mode() === 'exact'} onPress={() => choose('exact')} testID={props.testID + '-exact'} />
        <Chip size="sm" label={tr('toolpad.bakeFrames')} selected={mode() === 'frames'} onPress={() => choose('frames')} testID={props.testID + '-frames'} />
        <Chip size="sm" label={tr('toolpad.bakeFit')} selected={mode() === 'fit'} onPress={() => choose('fit')} testID={props.testID + '-fit'} />
      </View>
      <If when={mode() === 'fit'}>
        <Each of={attrs()} key={(a) => a}>
          {(a) => (
            <View class="gap-(--space-1)">
              <Text class={SMALL + ' text-muted-foreground'}>{tr('toolpad.bakeTolerance', { attr: a() })}</Text>
              <View>
                <NumberField
                  label={tr('toolpad.bakeTolerance', { attr: a() })}
                  value={tolerances()[a()] ?? startingTolerance(a())}
                  min={0.0001}
                  max={1000}
                  step={startingTolerance(a()) < 0.01 ? 0.001 : 0.05}
                  decimals={4}
                  onChange={(v) => tolerances.set({ ...tolerances(), [a()]: Math.max(0.0001, v) })}
                  testID={props.testID + '-tolerance-' + a()}
                />
              </View>
            </View>
          )}
        </Each>
      </If>
      <If
        when={current()}
        else={
          <Button testID={props.testID + '-preview'} size="sm" variant="outlined" disabled={!available()} label={tr('toolpad.bakePreview')} onPress={prepare} />
        }
      >
        {(p) => (
          <View class="gap-(--space-2) rounded-(--radius-lg) bg-surface-container-high p-(--space-2)" testID={props.testID + '-result'}>
            <Each of={p().targets} key={(t) => t.element + '.' + t.attr}>
              {(t) => (
                <View class="gap-(--space-1)">
                  <Text class={SMALL + ' text-foreground'}>{t().element + '.' + t().attr}</Text>
                  <Text class={SMALL + ' tabular-nums text-muted-foreground'}>{window(p(), t())}</Text>
                  <Text class={SMALL + ' tabular-nums text-muted-foreground'}>
                    {tr('toolpad.bakeTarget', { frames: t().sampled, keys: t().keys, error: errorText(t().maxError), frame: t().worstFrame })}
                  </Text>
                  <If when={t().why}>
                    <Text class={SMALL + ' text-muted-foreground'}>{tr(t().why === 'long' ? 'toolpad.bakeLong' : 'toolpad.bakeMissed')}</Text>
                  </If>
                </View>
              )}
            </Each>
            <Text class={SMALL + ' text-muted-foreground'}>{tr(props.target.kind === 'control' ? 'toolpad.bakeReplaceAll' : 'toolpad.bakeReplaceOne')}</Text>
            <View class="flex-row gap-(--space-1)">
              <Button
                testID={props.testID + '-cancel'}
                size="sm"
                variant="tonal"
                label={tr('toolpad.cancel')}
                onPress={() => (plan.set(null), props.onDone?.())}
              />
              <Button testID={props.testID + '-confirm'} size="sm" disabled={!available()} label={tr('toolpad.bakeApply', { n: total() })} onPress={commit} />
            </View>
          </View>
        )}
      </If>
      <If when={error()}>
        <Text class={SMALL + ' text-destructive'} testID={props.testID + '-error'}>
          {error()}
        </Text>
      </If>
    </View>
  );
}
