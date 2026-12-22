// A clip's sound effects in the tab column (docs/decisions/media.md#sound-effects): each effect a row under its clip, as
// a layer's nodes are under it, opened on every value it turns at its default, with the range and unit of the
// effect's table (tsx-keys.ts effectParams) as a slider and a keyframe button where it keys; its menu takes it away
// (sound-menu.ts). Written where it is, `voice/pitchShift`, with set_tsx_attr.
import { computed, type JSX, View } from 'nsh';
import type { TsxEl } from '../../core/tsx-tree.ts';
import { RightMenu } from '../ui/menu';
import { nodeIcon } from './node-look';
import { byName } from './params';
import { Branch } from './preview-branch';
import { viewOnlyNow } from './read-only';
import { effectEntries, soundKinds } from './sound-menu';
import type { RowProps } from './text-values';
import { tsxState } from './tsx-open';
import { Row } from './tsx-tree-row';

/** What the tab column keeps of its rows: which are open, and which show only their keyframed values. */
export type TreeState = {
  opened: (key: string) => boolean;
  toggle: (key: string) => void;
  count: (id: string) => number;
  keysOnly: (id: string) => boolean;
  showKeys: (id: string) => void;
};

/** One of a clip's sound effects (docs/decisions/media.md#sound-effects): its row, opened on every value it turns, each
 * tuned and keyframed where it is written, `voice/pitchShift`, and its menu takes it away. */
export function EffectRow(props: {
  clip: TsxEl;
  effect: TsxEl;
  last: boolean;
  only: boolean;
  tree: TreeState;
  row: (p: RowProps & { nested?: boolean }) => JSX.Element;
}) {
  const { opened, toggle, count, keysOnly: only, showKeys } = props.tree;
  const ValueRow = props.row;
  const key = () => `${props.clip.id}/${props.effect.id}`;
  const kind = () => soundKinds()?.find((k) => k.tag === props.effect.tag);
  const names = computed(() => {
    const k = kind();
    const all = k ? [...k.params.map((p) => p.id), ...(k.choice ? [k.choice.id] : [])] : [];
    return props.only || only(key()) ? all.filter((a) => byName().get(key() + '/' + a)?.stops?.length) : all;
  });
  const sourceOf = (name: string) => {
    const k = kind()!;
    const d = k.params.find((p) => p.id === name);
    return props.effect.attrs[name] ?? (d ? `{${d.defaultValue}}` : `"${k.choice!.values[0]}"`);
  };
  const composition = () => /^compositions\/(.+)\.tsx$/.exec(tsxState().path ?? '')?.[1];
  const shown = () => props.only || only(key()) || opened(key());
  return (
    <Branch last={props.last}>
      <RightMenu items={() => (composition() && !viewOnlyNow() ? effectEntries(composition()!, key()) : [])}>
        <Row
          icon={nodeIcon(props.effect)}
          open={opened(key())}
          picked={false}
          title={props.effect.id}
          keys={count(key())}
          only={props.only || only(key())}
          onKeys={() => showKeys(props.only ? props.clip.id : key())}
          properties={shown()}
          toggleProperties={() => (props.only || only(key()) ? showKeys(props.only ? props.clip.id : key()) : toggle(key()))}
          depth={1}
          onPress={() => toggle(key())}
          testID={`tsx-effect-${props.effect.id}`}
        />
      </RightMenu>
      <If when={shown()}>
        <View testID={`tsx-effect-values-${props.effect.id}`}>
          <Each of={names().map((name) => ({ name, src: sourceOf(name) }))} key={(x: { name: string; src: string }) => `${x.name}=${x.src}`}>
            {(x: () => { name: string; src: string }) => (
              <ValueRow last={names().at(-1) === x().name} layer="" nested tag={props.effect.tag} node={key()} name={x().name} src={x().src} />
            )}
          </Each>
        </View>
      </If>
    </Branch>
  );
}
