// Copying another project's tokens into this one: the ones this project has with another value are asked about first,
// in a dialog that shows both. Split from assets.tsx.
import { Scroll, Text, View } from 'nsh';
import { Button } from '../ui/button';
import { Icon } from '../ui/icon';
import type { RpcInput, RpcResults } from '../../core/operation-rpc.ts';
import { rpc } from '../api';
import { tell, tellError } from '../store';
import { Dialog } from 'nsh/base';
import { dialogBox } from '../ui/dialog';
import { cornersOf } from '../ui/list';
import { reloadTokens } from './choices';
import { t as tr } from 'nsh/i18n';
import { here, scoped } from '../scope';
import { browse, importing, keyOf, picked, type Row } from './assets-library';
import { errorWords } from './error-words';

/** Copies tokens of another project's into this one's own, as files are copied. Ones this project has with another
 * value are asked about first: theirs in place of this project's, or both kept (theirs as brand.red-2). */
export const clashes = scoped<{ rows: Row[]; list: RpcResults['import_tokens']['conflicts'] } | null>(null);
export async function importTokens(rows: Row[], conflicts?: RpcInput<'import_tokens'>['conflicts']) {
  const project = rows[0]?.project;
  if (!project) return;
  importing.set(keyOf(rows[0]!));
  const w = here();
  try {
    const got = await rpc(
      'import_tokens',
      {
        project: project.id,
        refs: rows.map((r) => `{${r.name}}`),
        conflicts,
      },
      w,
    );
    if (got.conflicts.length && !conflicts) return w.run(() => clashes.set({ rows, list: got.conflicts }));
    w.run(reloadTokens);
    await w.run(browse);
    w.run(() => {
      clashes.set(null);
      picked.set([]);
      tell(tr('library.tokens_copied', { n: got.imported.length + got.shared.length }));
    });
  } catch (e) {
    w.run(() => tellError(errorWords(e), e));
  } finally {
    w.run(() => importing.set(''));
  }
}
export const say = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));
/** The tokens a set being copied in would change: replace them with its values, or keep this project's. */
export function ClashDialog() {
  const c = () => clashes();
  return (
    <Dialog
      open={!!c()}
      onOpenChange={({ open }) => !open && clashes.set(null)}
      accessibilityLabel={tr('library.token_clash_title')}
      style={dialogBox(480)}
      class="m-auto gap-(--space-4) rounded-(--radius-xl) bg-surface-container-high p-(--space-6) shadow-lg"
      backdropClass="absolute inset-0 bg-scrim/40"
      testID="token-clash"
    >
      <Text class="text-(length:--type-title-large) leading-(--type-title-large-line) text-foreground">{tr('library.token_clash_title')}</Text>
      <Text class="tabular-nums text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">
        {tr('library.token_clash_body', { n: c()?.list.length ?? 0 })}
      </Text>
      <Scroll class="shrink" contentClass="gap-(--space-1)">
        {(c()?.list ?? []).map((x, k, all) => (
          <View class={`flex-row items-center gap-(--space-3) bg-surface-container-highest px-(--space-3) py-(--space-2) ${cornersOf(k, all.length)}`}>
            <Text class="flex-1 truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{x.ref}</Text>
            <ClashValue v={x.mine} />
            <Icon name="chevron-right" size={16} tone="muted-foreground" />
            <ClashValue v={x.theirs} />
          </View>
        ))}
      </Scroll>
      <View class="flex-row justify-end gap-(--space-2)">
        <Button label={tr('common.cancel')} variant="text" onPress={() => clashes.set(null)} testID="token-clash-cancel" />
        <Button label={tr('library.token_clash_copy')} variant="tonal" onPress={() => void importTokens(c()!.rows, 'copy')} testID="token-clash-copy" />
        <Button label={tr('library.token_clash_replace')} onPress={() => void importTokens(c()!.rows, 'replace')} testID="token-clash-replace" />
      </View>
    </Dialog>
  );
}
/** A value in the clash list: a colour as its swatch, anything else as written. */
export function ClashValue(props: { v: unknown }) {
  const v = say(props.v);
  return /^#[0-9a-f]{3,8}$/i.test(v) ? (
    <View class="h-6 w-6 rounded-(--radius-xs)" style={{ backgroundColor: v }} />
  ) : (
    <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{v}</Text>
  );
}
