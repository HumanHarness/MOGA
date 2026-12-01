// The model service the `api` engine runs on, on the person's own key (agent/providers.ts): pick a service, paste a
// key, pick a model. Saving asks the service for its models first, so a key it refuses says so here and is not kept.
// The same panel on the desktop and on the web; the onboarding guide points at its testIDs.
import { openUrl, signal, Text, View } from 'nsh';
import { Picker } from '../ui/select';
import { TextField } from '../ui/field';
import { Button } from '../ui/button';
import { brandOf, providerBrand } from '../ui/brand';
import { op } from '../api';
import { engines } from '../store';
import type { Engine } from '../api';
import { t as tr } from 'nsh/i18n';

export type ProviderRow = { id: string; label: string; keyUrl: string | null; hasKey: boolean; model: string | null; models: string[]; url?: string };
export const providers = signal<{ active: string | null; providers: ProviderRow[] } | null>(null);
export const loadProviders = () => op<{ active: string | null; providers: ProviderRow[] }>('list_providers').then(providers.set, () => providers.set(null));

export function ProviderSettings() {
  const chosen = signal<string | null>(null);
  const key = signal('');
  const url = signal('');
  const model = signal<string | null>(null);
  const models = signal<string[] | null>(null);
  const status = signal<{ ok: boolean; text: string } | null>(null);
  const busy = signal(false);
  void loadProviders();

  const id = () => chosen() ?? providers()?.active ?? 'deepseek';
  const row = () => providers()?.providers.find((p) => p.id === id());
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
      models.set(r.models);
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

  const options = () => [...new Set([model() ?? row()?.model ?? '', ...(models() ?? row()?.models ?? [])].filter(Boolean))];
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
      <TextField
        value={key()}
        onChange={key.set}
        onSubmit={() => void save()}
        label="API key"
        placeholder={row()?.hasKey ? tr('providers.key_kept') : tr('providers.key_paste')}
        testID="settings-key"
      />
      <Picker
        items={options().map((m) => ({ value: m, title: m, brand: brandOf({ model: m, provider: id() }) }))}
        value={model() ?? row()?.model ?? null}
        placeholder={tr('providers.model')}
        onChange={model.set}
        label={tr('providers.model')}
        outlined
        testID="settings-model"
      />
      <View class="flex-row flex-wrap items-center gap-(--space-2)">
        <Button
          label={busy() ? tr('providers.checking') : tr('providers.save')}
          disabled={busy() || (!key().trim() && !row()?.hasKey)}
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
