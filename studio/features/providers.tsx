// The model service the `api` engine runs on, on the person's own key (agent/providers.ts): pick a service, paste a
// key, pick a model. Saving asks the service for its models first, so a key it refuses says so here and is not kept.
// The model list is the service's own, all of it (list_models), read as soon as there is a key to read it with: a
// combo box that typing narrows and the arrows and Return pick from.
// The same panel on the desktop and on the web; the onboarding guide points at its testIDs.
import { batch, effect, openUrl, signal, Text, untracked, View } from 'nsh';
import { Picker } from '../ui/select';
import { Combo } from '../ui/combo';
import { TextField } from '../ui/field';
import { Button } from '../ui/button';
import { brandOf, providerBrand } from '../ui/brand';
import { op, WEB } from '../api';
import { Icon } from '../ui/icon';
import { engines, loadAgentModels } from '../store';
import type { Engine } from '../api';
import { t as tr } from 'nsh/i18n';

export type ProviderRow = {
  id: string;
  label: string;
  keyUrl: string | null;
  hasKey: boolean;
  model: string | null;
  models: string[];
  url?: string;
  /** The environment variable its key can come from. */
  env?: string;
  /** Where the key it has came from: saved here, or that environment variable. */
  keyFrom?: 'saved' | 'env' | null;
  /** It runs on this computer and needs no key. */
  local?: boolean;
};
type ModelInfo = { id: string; name?: string };
type ModelList = { live: boolean; models: ModelInfo[] };
export const providers = signal<{ active: string | null; providers: ProviderRow[] } | null>(null);
export const loadProviders = () => op<{ active: string | null; providers: ProviderRow[] }>('list_providers').then(providers.set, () => providers.set(null));

/** What a form that sets the model service up holds, and how it saves: Settings' full panel and the composer's short
 * one share it. Saving asks the service first (set_provider), so a refused key says so and is not kept. */
function providerForm() {
  const chosen = signal<string | null>(null);
  const key = signal('');
  const url = signal('');
  const model = signal<string | null>(null);
  const status = signal<{ ok: boolean; text: string } | null>(null);
  const busy = signal(false);
  const id = () => chosen() ?? providers()?.active ?? 'deepseek';
  const row = () => providers()?.providers.find((p) => p.id === id());
  const pick = (v: string) => {
    batch(() => {
      chosen.set(v);
      key.set('');
      model.set(null);
      status.set(null);
      url.set(providers()?.providers.find((p) => p.id === v)?.url ?? '');
    });
  };
  const save = async () => {
    busy.set(true);
    status.set(null);
    try {
      const r = await op<{ model: string | null; models: string[]; ready: boolean }>('set_provider', {
        provider: id(),
        ...(key().trim() ? { key: key().trim() } : {}),
        ...(model() ? { model: model() } : {}),
        ...(id() === 'custom' ? { url: url().trim() } : {}),
      });
      model.set(r.model);
      key.set('');
      status.set(r.ready ? { ok: true, text: tr('providers.ready', { name: `${row()?.label} · ${r.model}` }) } : { ok: false, text: tr('providers.need_key') });
      await loadProviders();
      engines.set(await op<Engine[]>('list_engines'));
      // the composer's model menu lists the service's models from now on
      void loadAgentModels(true);
    } catch (e) {
      status.set({ ok: false, text: (e as Error).message });
    } finally {
      busy.set(false);
    }
  };
  /** Nothing to save with: no key typed or kept, and the service needs one. */
  const empty = () => !key().trim() && !row()?.hasKey && !row()?.local;
  const keyHint = () =>
    row()?.local
      ? tr('providers.local')
      : row()?.hasKey
        ? row()?.keyFrom === 'env'
          ? tr('providers.env_key', { env: row()!.env ?? '' })
          : tr('providers.key_kept')
        : tr('providers.key_paste');
  const items = () =>
    (providers()?.providers ?? []).map((p) => ({
      value: p.id,
      title: p.hasKey ? tr('providers.has_key', { name: p.label }) : p.label,
      brand: providerBrand(p.id),
    }));
  return { chosen, key, url, model, status, busy, id, row, pick, save, empty, keyHint, items };
}

export function ProviderSettings() {
  const { key, url, model, status, busy, id, row, pick, save, empty, keyHint, items } = providerForm();
  const models = signal<ModelList | null>(null);
  const loading = signal(false);
  void loadProviders();

  // the service's whole list, with the key typed (once it looks whole), else the saved one; the last asked wins
  let asked = 0;
  const read = async () => {
    const n = ++asked;
    const typed = key().trim();
    loading.set(true);
    try {
      const r = await op<ModelList>('list_models', {
        provider: id(),
        ...(typed.length >= 16 ? { key: typed } : {}),
        ...(id() === 'custom' ? { url: url().trim() } : {}),
      });
      if (n === asked) models.set(r);
    } catch (e) {
      if (n === asked) status.set({ ok: false, text: (e as Error).message });
    } finally {
      if (n === asked) loading.set(false);
    }
  };
  let wait: ReturnType<typeof setTimeout> | undefined;
  effect(() => {
    id();
    key();
    url();
    providers();
    clearTimeout(wait);
    wait = setTimeout(() => void untracked(read), 400);
  });
  // another service's list is not this one's
  effect(() => {
    id();
    untracked(() => models.set(null));
  });

  const current = () => model() ?? row()?.model ?? null;
  // the service's list (or its suggestions until it is read), with the chosen model kept in it
  const options = (): ModelInfo[] => {
    const list = models()?.models ?? (row()?.models ?? []).map((m) => ({ id: m }));
    const c = current();
    return c && !list.some((m) => m.id === c) ? [{ id: c }, ...list] : list;
  };
  const footer = (shown: number) =>
    loading() && !models()
      ? tr('providers.loading_models')
      : models()?.live
        ? tr('providers.n_models', { n: shown, name: row()?.label ?? '' })
        : tr('providers.suggested');
  return (
    <View class="gap-(--space-3)">
      <Picker items={items()} value={id()} onChange={pick} label={tr('settings.providers')} outlined testID="settings-provider" />
      <If when={id() === 'custom'}>
        <TextField value={url()} onChange={url.set} label={tr('providers.url')} placeholder={tr('providers.url_hint')} testID="settings-url" />
      </If>
      <If when={!row()?.local} else={<Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{keyHint()}</Text>}>
        <TextField value={key()} onChange={key.set} onSubmit={() => void save()} label="API key" placeholder={keyHint()} testID="settings-key" />
      </If>
      <Combo
        items={options().map((m) => ({ value: m.id, title: m.name ?? m.id, detail: m.id, brand: brandOf({ model: m.id, provider: id() }) }))}
        value={current()}
        onChange={model.set}
        label={tr('providers.model')}
        placeholder={tr('providers.search')}
        empty={tr('providers.no_match')}
        footer={footer}
        testID="settings-model"
      />
      <View class="flex-row flex-wrap items-center gap-(--space-2)">
        <Button
          label={busy() ? tr('providers.checking') : tr('providers.save')}
          disabled={busy() || empty()}
          onPress={() => void save()}
          testID="settings-key-save"
        />
        <If when={row()?.keyUrl}>
          <Button label={tr('providers.get_key')} variant="text" onPress={() => void openUrl(row()!.keyUrl!).catch(() => {})} testID="settings-key-link" />
        </If>
      </View>
      <If when={status()}>
        <Text
          class={`text-(length:--type-body-small) leading-(--type-body-small-line) ${status()!.ok ? 'text-foreground' : 'text-destructive'}`}
          testID="settings-key-status"
        >
          {status()!.text}
        </Text>
      </If>
    </View>
  );
}

/** A step of the composer's setup: its number in a small round badge, then what it asks. */
function Step(props: { n: number; label: string }) {
  return (
    <View class="flex-row items-center gap-(--space-2)">
      <View class="h-5 w-5 items-center justify-center rounded-(--radius-full) bg-primary">
        <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-medium text-primary-foreground">{String(props.n)}</Text>
      </View>
      <Text class="text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-foreground">{props.label}</Text>
    </View>
  );
}

/**
 * The composer's own way to a first answer while nothing can answer yet: pick a model service, paste its key,
 * connect, all where the message is being typed, without going to Settings. The service's suggested model is taken;
 * the composer's model menu changes it once there is a key. On the desktop, a login to Claude Code or Codex made
 * outside the Studio is found again with 再检查一次. Gone as soon as something can answer.
 */
export function KeySetup() {
  const { key, url, status, busy, id, row, pick, save, empty, keyHint, items } = providerForm();
  const rechecking = signal(false);
  void loadProviders();
  const recheck = async () => {
    rechecking.set(true);
    try {
      engines.set(await op<Engine[]>('list_engines'));
      void loadAgentModels(true);
      if (!engines().some((e) => e.ok)) status.set({ ok: false, text: tr('chat.setup.still_none') });
    } catch (e) {
      status.set({ ok: false, text: (e as Error).message });
    } finally {
      rechecking.set(false);
    }
  };
  return (
    <View class="gap-(--space-4) rounded-(--radius-lg) bg-surface-container-high p-(--space-4)" testID="chat-setup">
      <View class="flex-row items-start gap-(--space-3)">
        <View class="h-10 w-10 items-center justify-center rounded-(--radius-full) bg-primary-container">
          <Icon name="key-round" size={20} tone="on-primary-container" />
        </View>
        <View class="flex-1 gap-(--space-1)">
          <Text class="text-(length:--type-title-small) leading-(--type-title-small-line) font-medium text-foreground">{tr('chat.setup.title')}</Text>
          <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
            {WEB ? tr('chat.setup.body_web') : tr('chat.setup.body')}
          </Text>
        </View>
      </View>
      <View class="gap-(--space-2)">
        <View class="flex-row items-center justify-between gap-(--space-2)">
          <Step n={1} label={tr('chat.setup.service')} />
          <Picker items={items()} value={id()} onChange={pick} label={tr('settings.providers')} align="end" testID="chat-setup-provider" />
        </View>
        <If when={id() === 'custom'}>
          <TextField value={url()} onChange={url.set} label={tr('providers.url')} placeholder={tr('providers.url_hint')} testID="chat-setup-url" />
        </If>
      </View>
      <View class="gap-(--space-2)">
        <View class="h-8 flex-row items-center justify-between gap-(--space-2)">
          <Step n={2} label={row()?.local ? tr('chat.setup.local') : tr('chat.setup.key')} />
          <If when={row()?.keyUrl}>
            <Button
              label={tr('providers.get_key')}
              icon="external-link"
              variant="text"
              size="sm"
              onPress={() => void openUrl(row()!.keyUrl!).catch(() => {})}
              testID="chat-setup-get-key"
            />
          </If>
        </View>
        <View class="flex-row items-center gap-(--space-2)">
          <View class="min-w-0 flex-1">
            <If
              when={!row()?.local}
              else={<Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{keyHint()}</Text>}
            >
              <TextField
                value={key()}
                onChange={key.set}
                onSubmit={() => !empty() && void save()}
                label="API key"
                placeholder={keyHint()}
                testID="chat-setup-key"
              />
            </If>
          </View>
          <Button
            label={busy() ? tr('providers.checking') : tr('chat.setup.connect')}
            icon="plug"
            disabled={busy() || empty()}
            onPress={() => void save()}
            testID="chat-setup-connect"
          />
        </View>
      </View>
      <If when={status()}>
        <Text
          class={`text-(length:--type-body-small) leading-(--type-body-small-line) ${status()!.ok ? 'text-foreground' : 'text-destructive'}`}
          testID="chat-setup-status"
        >
          {status()!.text}
        </Text>
      </If>
      <If when={!WEB}>
        <View class="flex-row items-center gap-(--space-2)" testID="chat-setup-login">
          <Text class="flex-1 text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('chat.setup.login')}</Text>
          <Button
            label={rechecking() ? tr('providers.checking') : tr('chat.setup.recheck')}
            icon="refresh-cw"
            variant="text"
            size="sm"
            disabled={rechecking()}
            onPress={() => void recheck()}
            testID="chat-setup-recheck"
          />
        </View>
      </If>
    </View>
  );
}
