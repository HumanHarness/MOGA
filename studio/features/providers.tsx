// The model service the `api` engine runs on, on the person's own key (agent/providers.ts): pick a service, paste a
// key, pick a model. Saving asks the service for its models first, so a key it refuses says so here and is not kept.
// The model list is the service's own, all of it (list_models), read as soon as there is a key to read it with: a
// combo box that typing narrows and the arrows and Return pick from.
// The same panel on the desktop and on the web; the onboarding guide points at its testIDs.
import { batch, computed, effect, openUrl, signal, Text, untracked, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { TextField } from '../ui/field';
import { Button } from '../ui/button';
import { BrandIcon, brandOf, providerBrand, type Brand } from '../ui/brand';
import { bareModel, bareName, ModelPicker, OTHER, type PickerRow } from './model-picker';
import { op, WEB } from '../api';
import { Icon } from '../ui/icon';
import { engines, loadAgentModels, uiLocale } from '../store';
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
  /** A model it serves free on a key anyone can make (agent/providers.ts): offered first in the setup card. */
  free?: { model: string; limits: string };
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
  return { chosen, key, url, model, status, busy, id, row, pick, save, empty, keyHint };
}

export function ProviderSettings() {
  const { key, url, model, status, busy, id, row, pick, save, empty, keyHint } = providerForm();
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
  const footer = (shown: number) =>
    loading() && !models()
      ? tr('providers.loading_models')
      : models()?.live
        ? tr('providers.n_models', { n: shown, name: row()?.label ?? '' })
        : tr('providers.suggested');
  return (
    <View class="gap-(--space-3)">
      {/* the same picker as the composer's setup: makers on the left, their models (and the service each comes
          through) on the right; the chosen service's whole list once there is a key to read it with */}
      <OfferPicker
        field
        testPrefix="settings"
        provider={id()}
        model={current() ?? row()?.models[0] ?? null}
        live={models()?.live ? { provider: id(), models: models()!.models } : null}
        footer={footer(models()?.models.length ?? row()?.models.length ?? 0)}
        onPick={(p, m) => {
          if (p !== id()) pick(p);
          model.set(m);
        }}
      />
      <If when={id() === 'custom'}>
        <TextField value={url()} onChange={url.set} label={tr('providers.url')} placeholder={tr('providers.url_hint')} testID="settings-url" />
      </If>
      <If when={!row()?.local} else={<Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{keyHint()}</Text>}>
        <TextField value={key()} onChange={key.set} onSubmit={() => void save()} label="API key" placeholder={keyHint()} testID="settings-key" />
      </If>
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

/** A model a service offers, as the setup lists it: the model (none for a service that lists its own, such as one on
 * this computer), the service it comes through, and the maker it is grouped under. */
type Offer = { provider: string; service: string; model: string | null; name?: string; brand: Brand | undefined; hasKey?: boolean };
const SEP = '\u0001';

/**
 * The model to start with and the service it comes through, in the same picker as the composer's model button: the
 * makers down the left (and the services on this computer or of one's own), the models of the one chosen on the right,
 * each saying which service it comes through.
 */
export function OfferPicker(props: {
  provider: string;
  model: string | null;
  onPick: (provider: string, model: string | null) => void;
  /** A service's own whole list, read with its key, in place of the models suggested for it. */
  live?: { provider: string; models: ModelInfo[] } | null;
  /** Drawn as a form field (Settings), not as a quiet button in a row (the composer's setup). */
  field?: boolean;
  /** Under the list: how many models the service has, or that they are still being read. */
  footer?: string;
  /** The testIDs' prefix: `<prefix>-provider` is the button, `<prefix>-family-<maker>` a maker. */
  testPrefix: string;
}) {
  const offers = computed<Offer[]>(() =>
    (providers()?.providers ?? []).flatMap((p): Offer[] => {
      const read: ModelInfo[] = props.live?.provider === p.id && props.live.models.length ? props.live.models : p.models.map((id) => ({ id }));
      // the model chosen stays in its service's list, listed there or not
      const kept = p.id === props.provider && props.model && !read.some((m) => m.id === props.model);
      const list = kept ? [{ id: props.model! }, ...read] : read;
      return list.length
        ? list.map((m) => ({
            provider: p.id,
            service: p.label,
            model: m.id,
            name: m.name,
            brand: brandOf({ model: m.id, provider: p.id }),
            hasKey: p.hasKey && !p.local,
          }))
        : [{ provider: p.id, service: p.label, model: null, brand: undefined, hasKey: p.hasKey && !p.local }];
    }),
  );
  const rowId = (o: Offer) => [o.provider, o.model ?? ''].join(SEP);
  const chosen = () => [props.provider, props.model ?? ''].join(SEP);
  const rows = computed<PickerRow[]>(() =>
    offers().map((o) => ({
      id: rowId(o),
      label: o.model === null ? o.service : o.name ? bareName(o.name) : bareModel(o.model),
      family: o.model === null ? OTHER : (o.brand ?? OTHER),
      brand: o.model ? o.brand : providerBrand(o.provider),
      ...(o.model ? { service: o.service, serviceBrand: providerBrand(o.provider) } : {}),
      hasKey: o.hasKey,
      keywords: [o.service, o.model ?? ''],
    })),
  );
  const current = () => offers().find((o) => rowId(o) === chosen()) ?? offers().find((o) => o.provider === props.provider);
  return (
    <ModelPicker
      class={props.field ? 'self-stretch' : 'min-w-0 shrink'}
      rows={rows()}
      chosen={chosen()}
      onPick={(id) => {
        const o = offers().find((x) => rowId(x) === id);
        if (o) props.onPick(o.provider, o.model);
      }}
      placement="bottom"
      align={props.field ? 'start' : 'end'}
      label={tr('chat.setup.service')}
      placeholder={tr('chat.setup.search')}
      empty={tr('providers.no_match')}
      footer={props.footer}
      testPrefix={props.testPrefix}
      menuTestID={`${props.testPrefix}-provider-menu`}
      footerTestID={`${props.testPrefix}-provider-count`}
      trigger={
        <View
          class={
            props.field
              ? 'h-10 flex-row items-center gap-(--space-2) rounded-(--radius) bg-muted px-(--space-4) hover:bg-surface-container-highest'
              : 'h-9 min-w-0 shrink flex-row items-center gap-(--space-2) rounded-(--radius-full) pr-(--space-3) pl-(--space-3) hover:bg-accent'
          }
          accessibilityLabel={tr('chat.setup.service')}
          testID={`${props.testPrefix}-provider`}
        >
          <BrandIcon brand={current()?.model ? current()!.brand : providerBrand(props.provider)} size={18} />
          <Text class="min-w-0 shrink truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">
            {current()
              ? current()!.model
                ? `${current()!.name ? bareName(current()!.name!) : bareModel(current()!.model!)} · ${current()!.service}`
                : current()!.service
              : tr('chat.setup.pick')}
          </Text>
          {props.field ? <View class="flex-1" /> : null}
          <Icon name="chevron-down" size={16} tone="muted-foreground" />
        </View>
      }
    />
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
/** The services with a model free on a key anyone can make in a minute (no card): one press picks the service and that
 * model, and says what the free use is limited by; step 2's 获取 key opens where the key is made. */
const FREE = {
  gemini: { name: 'providers.free_name_gemini', note: 'providers.free_gemini' },
  zhipu: { name: 'providers.free_name_zhipu', note: 'providers.free_zhipu' },
  openrouter: { name: 'providers.free_name_openrouter', note: 'providers.free_openrouter' },
} as const;
const freeOf = (id: string) => FREE[id as keyof typeof FREE];
function FreeOffers(props: { id: string; onPick: (p: ProviderRow) => void }) {
  // GLM first where the Studio speaks Chinese: it is the one reachable from mainland China without Google or a card
  const offers = () =>
    (providers()?.providers ?? [])
      .filter((p) => p.free && freeOf(p.id))
      .sort((a, b) => (uiLocale().startsWith('zh') ? Number(b.id === 'zhipu') - Number(a.id === 'zhipu') : 0));
  const chosen = () => offers().find((p) => p.id === props.id);
  return (
    <If when={offers().length}>
      <View class="gap-(--space-2)" testID="chat-setup-free">
        <Text class="text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-foreground">{tr('chat.setup.free')}</Text>
        <View class="flex-row flex-wrap gap-(--space-2)">
          {offers().map((p) => (
            <Press
              onPress={() => props.onPick(p)}
              selected={props.id === p.id}
              class="group h-8 flex-row items-center gap-(--space-2) rounded-(--radius-full) bg-muted px-(--space-3) hover:bg-accent selected:bg-secondary-container"
              accessibilityLabel={tr(freeOf(p.id).name)}
              testID={`chat-setup-free-${p.id}`}
            >
              {props.id === p.id ? <Icon name="check" size={16} tone="on-secondary-container" /> : <BrandIcon brand={providerBrand(p.id)} size={16} />}
              <Text class="text-(length:--type-label-large) leading-(--type-label-large-line) text-foreground group-selected:text-on-secondary-container">
                {tr(freeOf(p.id).name)}
              </Text>
            </Press>
          ))}
        </View>
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID="chat-setup-free-note">
          {chosen() ? tr(freeOf(chosen()!.id).note) : tr('chat.setup.free_hint')}
        </Text>
      </View>
    </If>
  );
}

export function KeySetup() {
  const { key, url, model, status, busy, id, row, pick, save, empty, keyHint } = providerForm();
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
      <FreeOffers
        id={id()}
        onPick={(p) => {
          pick(p.id);
          model.set(p.free!.model);
        }}
      />
      <View class="gap-(--space-2)">
        <View class="flex-row items-center justify-between gap-(--space-2)">
          <View class="shrink-0">
            <Step n={1} label={tr('chat.setup.service')} />
          </View>
          <OfferPicker
            testPrefix="chat-setup"
            provider={id()}
            model={model() ?? row()?.model ?? row()?.models[0] ?? null}
            onPick={(p, m) => {
              pick(p);
              model.set(m);
            }}
          />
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
