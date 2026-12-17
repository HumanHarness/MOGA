import { Scroll, signal, Text, View } from 'nsh';
import { Dialog } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { base, rpc, stillInProject, WEB, type CompareView } from '../api';
import { ask } from '../query';
import { here } from '../scope';
import { info, loadVersions, playing, refresh, reviseProject, tell } from '../store';
import { Button } from '../ui/button';
import { dialogBox } from '../ui/dialog';
import { endDiff, target } from './diff-status';
import { viewOnlyNow } from './project-access';
import { errorWords } from './error-words';

export type Branch = { branch: string; head: string; paths: string[] };

// Another agent may advance a branch without changing the project history. Pin the list when History opens.
export function branchChoices() {
  const choices = signal<{ composition: string; rows: Branch[] } | null>(null);
  let request = 0;
  return {
    rows: (composition?: string) => (composition && choices()?.composition === composition ? choices()!.rows : []),
    load(composition?: string) {
      const id = ++request;
      choices.set(null);
      if (WEB || !composition || !info()?.compositions.some((c) => c.name === composition && 'format' in c && c.format === 'tsx')) return;
      const w = here();
      const current = stillInProject(w);
      void ask(['list_branches', base(), composition], () => rpc('list_branches', { composition }, w), 0)
        .then(({ branches }) => {
          if (request === id && current()) choices.set({ composition, rows: branches });
        })
        .catch((e: Error) => {
          if (request === id && current()) w.run(() => tell(errorWords(e)));
        });
    },
  };
}

type Item = NonNullable<CompareView['grid']>[number];

export function UseBranch(props: { item?: Item; slot: string; ready: boolean }) {
  const choice = signal<Item | null>(null);
  const working = signal(false);
  const active = () => !WEB && props.item?.branch && props.item.composition && !viewOnlyNow();
  const current = () => !!choice() && choice() === props.item && active() && props.ready;
  const cancel = () => {
    if (!working()) choice.set(null);
  };
  const use = async () => {
    const chosen = choice();
    if (!current() || !chosen?.branch || !chosen.composition || working()) return;
    const w = here();
    const same = stillInProject(w);
    const view = target();
    working.set(true);
    try {
      await rpc(
        'adopt_branch',
        { composition: chosen.composition, branch: chosen.branch, expected: chosen.id, message: tr('compare.branch_applied', { name: chosen.branch }) },
        w,
      );
      if (!same()) return;
      await w.run(() => {
        if (target() === view) endDiff();
        reviseProject();
        return Promise.all([refresh(), loadVersions()]);
      });
    } catch (e) {
      if (same()) w.run(() => tell((e as Error).message));
    } finally {
      choice.set(null);
      working.set(false);
    }
  };
  const title = () => props.slot + ' · ' + tr('compare.branch_title', { name: choice()?.branch ?? '' });
  return (
    <If when={active()}>
      <Button
        label={tr('compare.branch_use', { slot: props.slot })}
        variant="tonal"
        size="md"
        icon="check"
        disabled={!props.ready || working()}
        onPress={() => {
          playing.set(false);
          choice.set(props.item ?? null);
        }}
        testID="branch-use"
      />
      <Dialog
        open={!!current()}
        onOpenChange={({ open }) => !open && cancel()}
        accessibilityLabel={title()}
        style={dialogBox(440)}
        class="m-auto gap-(--space-4) rounded-(--radius-xl) bg-surface-container-high p-(--space-6) shadow-lg"
        backdropClass="absolute inset-0 bg-scrim/40"
        testID="branch-dialog"
      >
        <Scroll class="shrink">
          <Text class="text-(length:--type-title-large) leading-(--type-title-large-line) text-foreground">{title()}</Text>
          <View class="pt-(--space-3)">
            <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">
              {tr('compare.branch_body', { name: choice()?.composition ?? '' })}
            </Text>
          </View>
        </Scroll>
        <View class="flex-row justify-end gap-(--space-2)">
          <Button label={tr('common.cancel')} variant="text" disabled={working()} onPress={cancel} testID="branch-cancel" />
          <Button label={tr('compare.branch_confirm')} disabled={working() || !current()} onPress={() => void use()} testID="branch-confirm" />
        </View>
      </Dialog>
    </If>
  );
}
