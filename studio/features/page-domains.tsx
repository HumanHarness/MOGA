// The web domains the project's HTML layers may read files from (page_domains, core/page-domains.ts): a list in the
// project's settings, where each is added or taken away at once, and a line over the project's window while the list
// holds one this device has not shown yet: a project opened from someone else, or a domain a collaborator added.
import { Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { PageDomains } from '../../core/page-domains.ts';
import { rpc, stillInProject } from '../api';
import { tellError } from '../error-notice';
import { here, scoped } from '../scope';
import { info } from '../store';
import { Button } from '../ui/button';
import { Chip } from '../ui/chip';
import { TextField } from '../ui/field';
import { Icon } from '../ui/icon';
import { Labeled } from './account';
import { errorWords } from './error-words';

const typed = scoped('');
const busy = scoped(false);
const error = scoped('');
const small = 'text-(length:--type-body-small) leading-(--type-body-small-line)';

/** The dialog opening: nothing typed, nothing said. What the list holds comes with the project's summary. */
export function openPageDomains() {
  typed.set('');
  error.set('');
}

/** Shows what an answer says in place of what the project's summary said. */
function heard(now: PageDomains) {
  const i = info();
  if (i) info.set({ ...i, pageDomains: now.domains.length ? now : undefined });
}

async function change(input: { add: string[] } | { remove: string[] }) {
  if (busy()) return;
  const w = here();
  const current = stillInProject(w);
  busy.set(true);
  error.set('');
  try {
    const now = await rpc('page_domains', input, w);
    if (current())
      w.run(() => {
        heard(now);
        if ('add' in input) typed.set('');
      });
  } catch (e) {
    if (current()) error.of(w).set((e as Error).message);
  } finally {
    busy.of(w).set(false);
  }
}
const add = () => {
  const domain = typed().trim();
  if (domain) void change({ add: [domain] });
};

export function PageDomainsSection() {
  const domains = () => info()?.pageDomains?.domains ?? [];
  // a view of someone's public link changes nothing
  const fixed = () => !!info()?.view;
  return (
    <Labeled label={tr('projects.page_domains')}>
      <View class="gap-(--space-2)" testID="page-domains">
        <Text class={`${small} text-muted-foreground`}>{tr('projects.page_domains_note')}</Text>
        {domains().length ? (
          <View class="flex-row flex-wrap gap-(--space-2)">
            {domains().map((d) => (
              <Chip
                key={d}
                label={d}
                icon="globe"
                tone="raised"
                onRemove={fixed() ? undefined : () => void change({ remove: [d] })}
                testID={`page-domain-${d}`}
              />
            ))}
          </View>
        ) : (
          <Text class={`${small} text-foreground`} testID="page-domains-none">
            {tr('projects.page_domains_none')}
          </Text>
        )}
        {fixed() ? null : (
          <View class="flex-row items-end gap-(--space-2)">
            <View class="grow">
              <TextField
                value={typed()}
                onChange={(v) => typed.set(v)}
                onSubmit={add}
                label={tr('projects.page_domains_add')}
                placeholder="cdn.example.com"
                testID="page-domains-field"
              />
            </View>
            <Button label={tr('projects.page_domains_go')} variant="tonal" disabled={busy() || !typed().trim()} onPress={add} testID="page-domains-add" />
          </View>
        )}
        {error() ? (
          <Text class={`${small} text-destructive`} testID="page-domains-error">
            {error()}
          </Text>
        ) : null}
      </View>
    </Labeled>
  );
}

/** Over a project's window while its list holds a domain not shown on this device: the whole list, the new ones named
 * first, until the person says they have read it. */
export function PageDomainsNote(props: { onSettings: () => void }) {
  const unseen = () => info()?.pageDomains?.unseen ?? [];
  const known = () => (info()?.pageDomains?.domains ?? []).filter((d) => !unseen().includes(d));
  const seen = async () => {
    const w = here();
    const current = stillInProject(w);
    const { domains } = info()!.pageDomains!;
    try {
      const now = await rpc('page_domains_seen', { domains }, w);
      if (current()) w.run(() => heard(now));
    } catch (e) {
      w.run(() => tellError(errorWords(e), e));
    }
  };
  return (
    <>
      {unseen().length ? (
        <View
          class="flex-row items-center gap-(--space-3) rounded-(--radius-lg) bg-secondary-container px-(--space-4) py-(--space-2)"
          testID="page-domains-note"
        >
          <Icon name="globe" size={18} tone="secondary-foreground" />
          <View class="flex-1 gap-(--space-1)">
            <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-secondary-foreground">
              {tr('projects.page_domains_new', { domains: unseen().join(tr('projects.page_domains_and')) })}
            </Text>
            {known().length ? (
              <Text class={`${small} text-secondary-foreground/80`}>
                {tr('projects.page_domains_known', { domains: known().join(tr('projects.page_domains_and')) })}
              </Text>
            ) : null}
          </View>
          {info()?.view ? null : (
            <Button label={tr('projects.page_domains_change')} variant="text" size="sm" onPress={props.onSettings} testID="page-domains-change" />
          )}
          <Button label={tr('projects.page_domains_ok')} size="sm" onPress={() => void seen()} testID="page-domains-ok" />
        </View>
      ) : null}
    </>
  );
}
