// The model service the `api` engine runs on, on the person's own key (agent/providers.ts): pick a service, paste a
// key, pick a model. Saving asks the service for its models first, so a key it refuses says so here and is not kept.
// The model list is the service's own, all of it (list_models), read as soon as there is a key to read it with: a
// combo box that typing narrows and the arrows and Return pick from.
// The same panel on the desktop and on the web; the onboarding guide points at its testIDs.
import { effect, openUrl, signal, Text, untracked, View } from 'nsh';
import { Picker } from '../ui/select';
import { Combo } from '../ui/combo';
import { TextField } from '../ui/field';
import { Button } from '../ui/button';
import { brandOf, providerBrand } from '../ui/brand';
import { op } from '../api';
import { engines } from '../store';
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

export function ProviderSettings() {
  const chosen = signal<string | null>(null);
  const key = signal('');
  const url = signal('');
  const model = signal<string | null>(null);
  const models = signal<ModelList | null>(null);
  const loading = signal(false);
  const status = signal<{ ok: boolean; text: string } | null>(null);
  const busy = signal(false);
  void loadProviders();

  const id = () => chosen() ?? providers()?.active ?? 'deepseek';
  const row = () => providers()?.providers.find((p) => p.id === id());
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
  const pick = (v: string) => {
    chosen.set(v);
    key.set('');
    models.set(null);
    model.set(null);
    status.set(null);
    url.set(providers()?.providers.find((p) => p.id === v)?.url ?? '');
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
    } catch (e) {
      status.set({ ok: false, text: (e as Error).message });
    } finally {
      busy.set(false);
    }
  };

  const current = () => model() ?? row()?.model ?? null;
  // the service's list (or its suggestions until it is read), with the chosen model kept in it
  const options = (): ModelInfo[] => {
    const list = models()?.models ?? (row()?.models ?? []).map((m) => ({ id: m }));
    const c = current();
    return c && !list.some((m) => m.id === c) ? [{ id: c }, ...list] : list;
  };
  const footer = () =>
    loading() && !models()
      ? tr('providers.loading_models')
      : models()?.live
        ? tr('providers.n_models', { n: models()!.models.length, name: row()?.label ?? '' })
        : tr('providers.suggested');
  const keyHint = () =>
    row()?.local
      ? tr('providers.local')
      : row()?.hasKey
        ? row()?.keyFrom === 'env'
          ? tr('providers.env_key', { env: row()!.env ?? '' })
          : tr('providers.key_kept')
        : tr('providers.key_paste');
  return (
    <View class="gap-(--space-3)">
      <Picker
        items={(providers()?.providers ?? []).map((p) => ({
          value: p.id,
          title: p.hasKey ? tr('providers.has_key', { name: p.label }) : p.label,
          brand: providerBrand(p.id),
        }))}
        value={id()}
        onChange={pick}
        label={tr('settings.providers')}
        outlined
        testID="settings-provider"
      />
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
        footer={footer()}
        testID="settings-model"
      />
      <View class="flex-row flex-wrap items-center gap-(--space-2)">
        <Button
          label={busy() ? tr('providers.checking') : tr('providers.save')}
          disabled={busy() || (!key().trim() && !row()?.hasKey && !row()?.local)}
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
