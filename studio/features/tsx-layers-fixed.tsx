// A colour, a switch or a word several picked layers share, in the tab column's header (tsx-layers-header.tsx, #2438):
// the value when they agree, 混合 when they differ, and what is picked or typed set on each of them in one
// set_tsx_attrs (held-layers.ts), so one undo takes it back from all of them; a colour dragged in the picker shows on
// every one of them on the stage as it moves. A word the format lists choices for (a text's align, a layer's blend) is
// picked from them; any other is typed.
import { Text, View, signal } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { choices } from '../../core/tsx-inputs.ts';
import { ColorValue } from '../ui/color';
import { TextField } from '../ui/field';
import { Picker } from '../ui/select';
import { Switch } from '../ui/switch';
import { timelineComposition } from '../store';
import { colorOf, tokenTitle } from './choices';
import { choicesOpened } from './preview-stage';
import { fixedDrafts, holdFixed, setFixed } from './held-layers';
import type { Fixed } from './tsx-layers';

const SMALL = 'text-(length:--type-body-small) leading-(--type-body-small-line)';

export function FixedRow(props: { fixed: Fixed }) {
  const f = () => props.fixed;
  const id = () => `tsx-layers-${f().attr}`;
  // what is held on it while a colour is dragged, else the layers' one value, null when they differ
  const now = () => fixedDrafts()[f().attr] ?? (f().same ? f().values[0]!.v : null);
  return (
    <View class="min-h-8 flex-row items-center gap-(--space-2)" testID={id()}>
      <Text class={`w-20 truncate ${SMALL} text-muted-foreground`}>{f().attr}</Text>
      <View class="min-w-0 flex-1 flex-row items-center gap-(--space-2)">
        <FixedField fixed={f()} now={now()} />
      </View>
    </View>
  );
}

function FixedField(props: { fixed: Fixed; now: string | boolean | null }) {
  const f = () => props.fixed;
  const set = (v: string | boolean) => void setFixed(f, v);
  const mixed = () => tr('graph.mixed');
  if (f().kind === 'color') {
    const c = () => (props.now === null ? null : (props.now as string));
    return (
      <ColorValue
        value={c() ?? ''}
        // differing colours show no colour of their own, only the word
        color={c() === null ? 'transparent' : colorOf(c()!, timelineComposition())}
        title={c() === null ? mixed() : /^\{[^{}]+\}$/.test(c()!) ? tokenTitle(c()!) : c()!}
        presets={[]}
        onMove={(v) => holdFixed(f, v)}
        onChange={set}
        label={f().attr}
        testID={`tsx-layers-${f().attr}-color`}
      />
    );
  }
  if (f().kind === 'switch')
    return (
      <>
        <Switch checked={props.now === true} onChange={set} label={f().attr} testID={`tsx-layers-${f().attr}-switch`} />
        <If when={props.now === null}>
          <Text class={`${SMALL} text-muted-foreground`} testID={`tsx-layers-${f().attr}-mixed`}>
            {mixed()}
          </Text>
        </If>
      </>
    );
  const listed = choices[f().attr];
  if (listed)
    return (
      <Picker
        label={f().attr}
        size="sm"
        // a word the list does not have stays pickable, as the single layer's field keeps it
        items={[...new Set([...listed, ...f().values.map((x) => x.v as string)])].map((value) => ({ title: value, value }))}
        value={props.now as string | null}
        placeholder={mixed()}
        onChange={set}
        onOpen={() => choicesOpened(f().attr)}
        testID={`tsx-layers-${f().attr}-choice`}
      />
    );
  return <Typed now={props.now as string | null} attr={f().attr} done={set} />;
}

/** A word typed: set on each layer as it is left or submitted, when it changed. */
function Typed(props: { now: string | null; attr: string; done: (t: string) => void }) {
  // what is typed, until it is written; null shows the value as it is in the file
  const draft = signal<string | null>(null);
  const end = () => {
    const t = draft();
    if (t !== null && t !== props.now) props.done(t);
    draft.set(null);
  };
  return (
    <TextField
      value={draft() ?? props.now ?? ''}
      placeholder={props.now === null ? tr('graph.mixed') : undefined}
      onChange={(t) => draft.set(t)}
      onSubmit={end}
      onBlur={end}
      label={props.attr}
      testID={`tsx-layers-${props.attr}-text`}
    />
  );
}
