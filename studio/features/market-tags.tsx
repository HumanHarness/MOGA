// The Marketplace's hot tags (hub_hot_tags): the tags the most listed packages carry, as a row of small chips under
// the type chips, each a filter (hub_search tag). Pressed, one narrows the list; pressed again, it lets go. The one
// picked stays first when it is not among the hot ones. A Hub from before tags has none, and the row is not there.
import { effect, signal, untracked, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { rpc } from '../api';
import type { RpcInput } from '../../core/operation-rpc.ts';
import { here } from '../scope';
import { queries } from '../query';
import { Chip } from '../ui/chip';

export function HotTags(props: {
  /** the kind the list shows (none: components and bundles; project) */
  kind: () => RpcInput<'hub_hot_tags'>['kind'];
  picked: () => string;
  onPick: (tag: string) => void;
  limit?: number;
  testID: string;
}) {
  // kept in the Studio's cache (query.ts): a list showing them again within a minute asks nothing and shows them at once
  const w = here();
  const key = (kind: string | undefined) => ['hub_hot_tags', kind ?? '', props.limit ?? 12];
  const hot = signal<string[]>(untracked(() => queries.getQueryData<string[]>(key(props.kind()))) ?? []);
  effect(() => {
    const kind = props.kind();
    void untracked(() =>
      queries
        .fetchQuery({
          queryKey: key(kind),
          queryFn: () => rpc('hub_hot_tags', { limit: props.limit ?? 12, ...(kind ? { kind } : {}) }, w).then((r) => r.tags.map((t) => t.tag)),
        })
        .then(hot.set, () => hot.set([])),
    );
  });
  const shown = () => (props.picked() && !hot().includes(props.picked()) ? [props.picked(), ...hot()] : hot());
  return (
    <If when={shown().length}>
      <View class="flex-row flex-wrap gap-(--space-2)" accessibilityLabel={tr('market.hot_tags')} testID={props.testID}>
        {shown().map((t) => (
          <Chip
            label={'#' + t}
            size="sm"
            selected={props.picked() === t}
            onPress={() => props.onPick(props.picked() === t ? '' : t)}
            testID={`${props.testID}-${t}`}
          />
        ))}
      </View>
    </If>
  );
}
