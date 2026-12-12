// What a reply's change was based on: the rules, the taste, earlier feedback and earlier changes the agent read and
// named on its operations (`basis`), shown under the elements it changed, so a person sees why the change is the way
// it is. Each is a chip; pressing one opens it in a few lines (lookup), with the elements it shaped and a way to go
// to it: a piece of feedback on the timeline, an earlier change before and after. Nothing here edits.
import { DEFAULT_ICON } from '../ui/labels';
import { computed, signal, Text, View } from 'nsh';
import { Button } from '../ui/button';
import { Chip } from '../ui/chip';
import { Icon, type IconName } from '../ui/icon';
import { rpc, type Basis, type RefDetail, type Unit } from '../api';
import { timeline } from '../store';
import { noteFocused, seek } from './feedback';
import { t as tr } from 'nsh/i18n';

export const BASIS_ICON: Record<Basis['kind'], IconName> = {
  rule: 'shield-check',
  taste: 'palette',
  feedback: 'message-square',
  commit: 'rotate-ccw-clock',
  composition: DEFAULT_ICON,
  asset: 'shapes',
  template: 'layout-template',
  reference: 'video',
  media: 'image',
  skill: 'slash',
  component: 'component',
  codebase: 'folder-code',
  token: 'swatch-book',
  site: 'globe',
  document: 'file-text',
};

/** A ref in a few words, for its chip: the rule's id, the feedback's or change's own words. */
const short = (b: Basis, n = 24) => {
  const s = b.kind === 'taste' ? tr('basis.taste') : b.title;
  return s.length > n ? `${s.slice(0, n).trimEnd()}…` : s;
};

/** What a ref says, in a few lines, from lookup: a rule's doc, the feedback's note, the change's message… */
function said(d: RefDetail | undefined): string {
  const x = d?.detail;
  if (!x) return '';
  if (d.kind === 'rule') return String(x.doc ?? x.because ?? '');
  if (d.kind === 'taste') return String(x.prose ?? '');
  if (d.kind === 'feedback') return String(x.note ?? '');
  if (d.kind === 'commit') return String(x.message ?? '');
  if (d.kind === 'skill') return String(x.body ?? '');
  return String(x.description ?? '');
}
/** The detail's heading: its kind, and its name where the text under it does not already say it (a rule's id, an
 * asset's name; a piece of feedback or an earlier change is its own words, shown in full below). */
const headOf = (b: Basis) => {
  const kind =
    b.kind === 'component' || b.kind === 'codebase' || b.kind === 'token' || b.kind === 'site' || b.kind === 'document'
      ? tr(`library.kind.${b.kind}`)
      : tr(`basis.kind_${b.kind}`);
  if (b.kind === 'feedback' || b.kind === 'commit') return kind;
  return `${kind} · ${b.kind === 'taste' ? tr('basis.taste') : b.title}`;
};
const clipText = (s: string, n = 280) => (s.length > n ? `${s.slice(0, n).trimEnd()}…` : s);

/** Under a reply's elements: what the change was based on. */
export function BasisRow(props: {
  basis: Basis[];
  units: Unit[];
  nameOf: (u: Unit) => string;
  /** Opens an earlier change before and after. */
  compare: (from: string, to: string, title: string) => void;
  testID?: string;
}) {
  const open = signal<string | null>(null);
  const details = signal<Record<string, RefDetail>>({});
  const toggle = (b: Basis) => {
    if (open() === b.ref) return open.set(null);
    open.set(b.ref);
    if (!details()[b.ref] && !b.gone)
      void rpc('lookup', { ref: b.ref })
        .then((d) => details.set({ ...details(), [b.ref]: { ...d, detail: d.detail as RefDetail['detail'] } }))
        .catch(() => {});
  };
  const shown = computed(() => props.basis.find((b) => b.ref === open()));
  const shaped = computed(() =>
    (shown()?.units ?? [])
      .map((id) => props.units.find((u) => u.id === id))
      .filter((u): u is Unit => !!u)
      .map(props.nameOf),
  );
  const goTo = (b: Basis) => {
    if (b.kind === 'feedback') {
      const n = timeline()?.notes.find((x) => x.id === b.id);
      if (n) seek(n.t);
      noteFocused.set(b.id);
      return;
    }
    const parent = details()[b.ref]?.detail?.parent;
    if (b.kind === 'commit' && typeof parent === 'string') props.compare(parent, b.id, b.title);
  };
  return (
    <If when={props.basis.length}>
      <View class="gap-(--space-2)" testID={props.testID}>
        <View class="flex-row items-center gap-(--space-2) pt-(--space-1)">
          <Icon name="bookmark" size={16} tone="muted-foreground" />
          <Text class="tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground">
            {tr('basis.title', { n: props.basis.length })}
          </Text>
        </View>
        <View class="flex-row flex-wrap items-center gap-(--space-2)">
          {props.basis.map((b) => (
            <Chip
              size="sm"
              icon={BASIS_ICON[b.kind]}
              label={short(b)}
              tone="raised"
              selected={open() === b.ref}
              onPress={() => toggle(b)}
              testID={`basis-${b.ref}`}
            />
          ))}
        </View>
        <If when={shown()}>
          <View class="gap-(--space-2) rounded-(--radius-lg) bg-surface-container-high px-(--space-4) py-(--space-3)" testID="basis-detail">
            <View class="flex-row items-center gap-(--space-2)">
              <Icon name={BASIS_ICON[shown()!.kind]} size={16} tone="muted-foreground" />
              <Text class="min-w-0 flex-1 truncate text-(length:--type-body-small) leading-(--type-body-small-line) font-medium text-foreground">
                {headOf(shown()!)}
              </Text>
            </View>
            <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-foreground">
              {shown()!.gone ? tr('basis.gone') : clipText(said(details()[shown()!.ref]) || shown()!.summary || '')}
            </Text>
            <If when={shaped().length}>
              <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground">
                {tr('basis.shaped', { names: shaped().join(tr('common.list_sep')) })}
              </Text>
            </If>
            <If when={shown()!.kind === 'feedback' || (shown()!.kind === 'commit' && typeof details()[shown()!.ref]?.detail?.parent === 'string')}>
              <View class="flex-row justify-end">
                <Button
                  label={shown()!.kind === 'feedback' ? tr('basis.show_feedback') : tr('basis.compare_commit')}
                  icon={shown()!.kind === 'feedback' ? 'message-square' : 'git-compare'}
                  variant="text"
                  size="sm"
                  onPress={() => goTo(shown()!)}
                  testID="basis-go"
                />
              </View>
            </If>
          </View>
        </If>
      </View>
    </If>
  );
}
