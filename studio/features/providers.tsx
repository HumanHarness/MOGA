// The model service the `api` engine runs on, on the person's own key (agent/providers.ts): pick a service, paste a
// key, pick a model. Saving asks the service for its models first, so a key it refuses says so here and is not kept.
// The model list is the service's own, all of it (list_models), read as soon as there is a key to read it with: a
// combo box that typing narrows and the arrows and Return pick from.
// The same panel on the desktop and on the web; the onboarding guide points at its testIDs.
import { batch, computed, effect, openUrl, signal, Text, untracked, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { TextField } from '../ui/field';
import { KeyField } from '../ui/key-field';
import { Button } from '../ui/button';
import { BrandIcon, brandOf, providerBrand, type Brand } from '../ui/brand';
import { ADD, bareModel, bareName, ModelPicker, OTHER, type PickerRow } from './model-picker';
import { inApp, rpc, WEB } from '../api';
import { Icon } from '../ui/icon';
import { spot } from '../ui/spot';
import { engines, loadAgentModels, uiLocale } from '../store';
import { t as tr } from 'nsh/i18n';
import { providerSetup, type Answer, type Setup } from './provider-setup';

import { isCustom, type ModelInfo, type ProviderId, type ProviderRow } from '../../core/model-rpc.ts';
export type { ProviderRow };
type ModelList = { live: boolean; models: ModelInfo[] };
export const providers = signal<{ active: string | null; providers: ProviderRow[] } | null>(null);
export const loadProviders = () => rpc('list_providers', {}).then(providers.set, () => providers.set(null));

/** What a form that sets the model service up holds, and how it saves: Settings' full panel and the composer's short
 * one share it. Saving asks the service first (set_provider), so a refused key says so and is not kept; what the
 * service still needs is said as it named it, and only for the last ask of the service picked now (provider-setup.ts). */
function providerForm() {
  const chosen = signal<string | null>(null);
  const key = signal('');
  // a custom service's address: what is typed, else the one saved (Settings opens on the saved service without a pick,
  // and saving there once sent an empty address over the saved one)
  const urlTyped = signal<string | null>(null);
  const url = Object.assign(() => urlTyped() ?? providers()?.providers.find((p) => p.id === id())?.url ?? '', { set: (v: string) => urlTyped.set(v) });
  const model = signal<string | null>(null);
  /** A model id typed by hand (a custom service's): the model, once something is typed. */
  const modelId = signal('');
  const status = signal<{ ok: boolean; text: string } | null>(null);
  const phase = signal<Setup>({ s: 'editing' });
  // a service list_providers named: one of agent/providers.ts's ids
  const id = () => (chosen() ?? providers()?.active ?? 'deepseek') as ProviderId;
  const row = () => providers()?.providers.find((p) => p.id === id());
  const said = (st: Setup) =>
    st.s === 'ready'
      ? { ok: true, text: tr('providers.ready', { name: `${row()?.label} · ${st.model}` }) }
      : st.s === 'missing'
        ? { ok: false, text: tr(`providers.need_${st.need}`) }
        : st.s === 'refused'
          ? { ok: false, text: st.error }
          : null;
  const setup = providerSetup((st) =>
    batch(() => {
      phase.set(st);
      status.set(said(st));
    }),
  );
  const busy = () => phase().s === 'checking';
  const pick = (v: string) => {
    batch(() => {
      setup.edit();
      chosen.set(v);
      key.set('');
      model.set(null);
      modelId.set('');
      urlTyped.set(null);
    });
  };
  const save = async () => {
    const ask = setup.check();
    let r: Answer & { models: string[] };
    const m = model();
    try {
      r = await rpc('set_provider', {
        provider: id(),
        ...(key().trim() ? { key: key().trim() } : {}),
        ...(m ? { model: m } : {}),
        ...(isCustom(id()) ? { url: url().trim() } : {}),
      });
    } catch (e) {
      setup.refuse(ask, (e as Error).message);
      return;
    }
    // an answer about a service picked away from, or to an ask pressed over, is not this form's any more; what it
    // saved is still read again below
    if (setup.answer(ask, r)) {
      model.set(r.model);
      key.set('');
      modelId.set('');
    }
    try {
      await loadProviders();
      engines.set(await rpc('list_engines', {}));
      // the composer's model menu lists the service's models from now on
      void loadAgentModels(true);
    } catch (e) {
      status.set({ ok: false, text: (e as Error).message });
    }
  };
  /** A model id typed: it is the model while something is typed. */
  const typeModel = (v: string) =>
    batch(() => {
      modelId.set(v);
      model.set(v.trim() || null);
    });
  /** A model picked from the list: what was typed gives way. */
  const takeModel = (m: string | null) =>
    batch(() => {
      modelId.set('');
      model.set(m);
    });
  /** Forgets a custom service with its address, key and models (remove_provider); the form moves to the one active
   * after it. */
  const removeService = async () => {
    try {
      const r = await rpc('remove_provider', { provider: id() });
      batch(() => {
        chosen.set(r.active);
        key.set('');
        model.set(null);
        modelId.set('');
        urlTyped.set(null);
        status.set(null);
      });
      await loadProviders();
      engines.set(await rpc('list_engines', {}));
      void loadAgentModels(true);
    } catch (e) {
      status.set({ ok: false, text: (e as Error).message });
    }
  };
  /** Forgets a model id added by hand (remove_model). */
  const removeModel = async (m: string) => {
    try {
      await rpc('remove_model', { provider: id(), model: m });
      if (model() === m) model.set(null);
      await loadProviders();
      void loadAgentModels(true);
    } catch (e) {
      status.set({ ok: false, text: (e as Error).message });
    }
  };
  /** Nothing to save with: no key typed or kept, and the service needs one (a custom one at a plain-http address, a
   * server on the person's own network, needs none: agent/providers.ts keyless). */
  const empty = () => !key().trim() && !row()?.hasKey && !row()?.local && !(isCustom(id()) && /^http:\/\//i.test(url().trim()));
  const keyHint = () =>
    row()?.local
      ? tr('providers.local')
      : row()?.hasKey
        ? row()?.keyFrom === 'env'
          ? tr('providers.env_key', { env: row()!.env ?? '' })
          : tr('providers.key_kept')
        : tr('providers.key_paste');
  // the list read for a service; another service's is not this one's
  const read_ = signal<{ id: string; list: ModelList } | null>(null);
  const models = () => (read_()?.id === id() ? read_()!.list : null);
  const loading = signal(false);
  // the service's whole list, with the key typed (once it looks whole), else the saved one; the last asked wins
  let asked = 0;
  const read = async () => {
    const n = ++asked;
    const typed = key().trim();
    const of = id();
    loading.set(true);
    try {
      const r = await rpc('list_models', {
        provider: id(),
        ...(typed.length >= 16 ? { key: typed } : {}),
        ...(isCustom(id()) ? { url: url().trim() } : {}),
      });
      if (n === asked) read_.set({ id: of, list: r });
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
  /** Under the model list: how many the service has, or that they are still being read. */
  const footer = (shown: number) =>
    loading() && !models()
      ? tr('providers.loading_models')
      : models()?.live
        ? tr('providers.n_models', { n: shown, name: row()?.label ?? '' })
        : isCustom(id())
          ? tr('providers.type_model')
          : tr('providers.suggested');
  const live = () => (models()?.live ? { provider: id(), models: models()!.models } : null);
  return {
    chosen,
    key,
    url,
    model,
    modelId,
    typeModel,
    takeModel,
    removeModel,
    removeService,
    status,
    busy,
    id,
    row,
    pick,
    save,
    empty,
    keyHint,
    models,
    footer,
    live,
  };
}

export function ProviderSettings() {
  const {
    key,
    url,
    model,
    modelId,
    typeModel,
    takeModel,
    removeModel,
    removeService,
    status,
    busy,
    id,
    row,
    pick,
    save,
    empty,
    keyHint,
    models,
    footer,
    live,
  } = providerForm();
  void loadProviders();
  const current = () => model() ?? row()?.model ?? null;
  return (
    <View class="gap-(--space-3)">
      {/* the same picker as the composer's setup: makers on the left, their models (and the service each comes
          through) on the right; the chosen service's whole list once there is a key to read it with */}
      <OfferPicker
        field
        testPrefix="settings"
        provider={id()}
        model={current() ?? row()?.models[0] ?? null}
        live={live()}
        footer={footer(models()?.models.length ?? row()?.models.length ?? 0)}
        onPick={(p, m) => {
          if (p !== id()) pick(p);
          takeModel(m);
        }}
      />
      <If when={isCustom(id())}>
        <TextField value={url()} onChange={url.set} label={tr('providers.url')} placeholder={tr('providers.url_hint')} testID="settings-url" />
        <TextField
          value={modelId()}
          onChange={typeModel}
          onSubmit={() => !empty() && void save()}
          label={tr('providers.model_id')}
          placeholder={tr('providers.model_id_hint')}
          testID="settings-model-id"
        />
        <AddedModels ids={row()?.added ?? []} chosen={model() ?? row()?.model ?? null} onPick={takeModel} onRemove={(m) => void removeModel(m)} />
      </If>
      <If when={!row()?.local} else={<Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{keyHint()}</Text>}>
        <KeyField value={key()} onChange={key.set} onSubmit={() => void save()} label="API key" placeholder={keyHint()} testID="settings-key" />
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
        {/* a saved custom address is forgotten here; another is added by picking the empty 自定义 in the list */}
        <If when={isCustom(id()) && row()?.url}>
          <Button label={tr('providers.remove_custom')} variant="text" onPress={() => void removeService()} testID="settings-remove-custom" />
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

/** The model ids added by hand for a custom service (Settings), as chips: one pressed is the model, its ✕ forgets it. */
function AddedModels(props: { ids: string[]; chosen: string | null; onPick: (m: string) => void; onRemove: (m: string) => void }) {
  return (
    <If when={props.ids.length}>
      <View class="gap-(--space-1)" testID="settings-added-models">
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('providers.added_models')}</Text>
        <View class="flex-row flex-wrap gap-(--space-2)">
          {props.ids.map((m) => (
            <View class={`${CHIP} pr-(--space-1) ${chipFill(props.chosen === m)}`}>
              <Press onPress={() => props.onPick(m)} selected={props.chosen === m} accessibilityLabel={m} testID={`settings-added-${m}`}>
                <Text class={chipText(props.chosen === m)}>{m}</Text>
              </Press>
              <Press
                onPress={() => props.onRemove(m)}
                class="size-6 items-center justify-center rounded-(--radius-full) hover:bg-accent"
                accessibilityLabel={tr('providers.remove_model', { id: m })}
                testID={`settings-remove-${m}`}
              >
                <Icon name="x" size={14} tone="muted-foreground" />
              </Press>
            </View>
          ))}
        </View>
      </View>
    </If>
  );
}

/** A model a service offers, as the setup lists it: the model (none for a service that lists its own, such as one on
 * this computer), the service it comes through, and the maker it is grouped under. */
type Offer = { provider: string; service: string; model: string | null; name?: string; brand: Brand | undefined; hasKey?: boolean; add?: boolean };
const SEP = '\u0001';

/**
 * The model to start with and the service it comes through, in the same picker as the composer's model button: the
 * makers down the left (and the services on this computer or of one's own), the models of the one chosen on the right,
 * each saying which service it comes through. Only the services set up (a key kept, or the one chosen now) list their
 * models, so a maker no service here serves is not on the rail; the rest wait under 添加服务, last.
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
  /** Only this service's models (the setup's last step, once the service is picked): the button says the model alone. */
  only?: string;
}) {
  // a custom service with an address is set up, with a key or (one on the local network) without
  const setUp = (p: ProviderRow) => (p.hasKey && !p.local) || (isCustom(p.id) && !!p.url) || p.id === props.provider;
  const offers = computed<Offer[]>(() =>
    (providers()?.providers ?? []).flatMap((p): Offer[] => {
      if (props.only && p.id !== props.only) return [];
      // a service not set up yet is offered to set up, not its models
      if (!props.only && !setUp(p)) return [{ provider: p.id, service: p.label, model: null, brand: undefined, add: true }];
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
  const rows = computed<PickerRow[]>((): PickerRow[] =>
    offers().map((o) => ({
      id: rowId(o),
      label: o.model === null ? o.service : o.name ? bareName(o.name) : bareModel(o.model),
      family: o.add ? ADD : o.model === null ? OTHER : (o.brand ?? OTHER),
      brand: o.model ? o.brand : providerBrand(o.provider),
      ...(o.model ? { service: o.service, serviceBrand: providerBrand(o.provider), fav: `${o.provider}/${o.model}` } : {}),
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
        if (o) return props.onPick(o.provider, o.model);
        // a model id typed for a custom service
        const [p, m] = id.split(SEP);
        if (isCustom(p) && m) props.onPick(p!, m);
      }}
      typed={
        isCustom(props.provider)
          ? (q) => ({ id: [props.provider, q].join(SEP), label: tr('providers.use_model', { id: q }), family: OTHER, keywords: [q] })
          : undefined
      }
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
                ? `${current()!.name ? bareName(current()!.name!) : bareModel(current()!.model!)}${props.only ? '' : ` · ${current()!.service}`}`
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

/** The services with a model free on a key anyone can make in a minute (no card), offered first as chips; picking one
 * takes that model too, and one short line says what the free use is limited by. */
const FREE = {
  gemini: { name: 'providers.free_name_gemini', note: 'providers.free_gemini' },
  zhipu: { name: 'providers.free_name_zhipu', note: 'providers.free_zhipu' },
  openrouter: { name: 'providers.free_name_openrouter', note: 'providers.free_openrouter' },
} as const;
const freeOf = (id: string) => FREE[id as keyof typeof FREE];
const CHIP = 'h-8 flex-row items-center gap-(--space-1) rounded-(--radius-full) px-(--space-3)';
/** A chip's fill: the chosen one stays filled under the pointer. */
const chipFill = (on: boolean) => (on ? 'bg-secondary-container' : 'bg-muted hover:bg-secondary-container');
const chipText = (on: boolean) =>
  `text-(length:--type-label-medium) leading-(--type-label-medium-line) ${on ? 'text-on-secondary-container' : 'text-foreground'}`;

/** The setup's first step: the recommended services as chips (GLM first in Chinese: reachable from mainland China
 * without Google or a card), then every other service in the same two-pane picker as the models. */
function ServiceStep(props: { id: string; onPick: (p: ProviderRow) => void }) {
  const all = () => providers()?.providers ?? [];
  const offers = () =>
    all()
      .filter((p) => p.free && freeOf(p.id))
      .sort((a, b) => (uiLocale().startsWith('zh') ? Number(b.id === 'zhipu') - Number(a.id === 'zhipu') : 0));
  const recommended = () => offers().some((p) => p.id === props.id);
  const rows = computed<PickerRow[]>((): PickerRow[] =>
    all()
      .filter((p) => !freeOf(p.id))
      .map((p) => ({ id: p.id, label: p.label, family: providerBrand(p.id) ?? OTHER, brand: providerBrand(p.id), hasKey: p.hasKey && !p.local })),
  );
  const other = () => all().find((p) => p.id === props.id && !recommended());
  return (
    <View class="gap-(--space-2)" testID="chat-setup-free">
      <View class="flex-row flex-wrap gap-(--space-2)">
        {offers().map((p) => (
          <Press
            onPress={() => props.onPick(p)}
            selected={props.id === p.id}
            class={`${CHIP} ${chipFill(props.id === p.id)}`}
            accessibilityLabel={tr(freeOf(p.id).name)}
            testID={`chat-setup-free-${p.id}`}
          >
            {props.id === p.id ? <Icon name="check" size={16} tone="on-secondary-container" /> : <BrandIcon brand={providerBrand(p.id)} size={16} />}
            <Text class={chipText(props.id === p.id)}>{tr(freeOf(p.id).name)}</Text>
          </Press>
        ))}
        <ModelPicker
          rows={rows()}
          chosen={other()?.id ?? null}
          onPick={(id) => {
            const p = all().find((x) => x.id === id);
            if (p) props.onPick(p);
          }}
          placement="bottom"
          align="start"
          label={tr('chat.setup.more')}
          placeholder={tr('chat.setup.search')}
          empty={tr('providers.no_match')}
          testPrefix="chat-setup-service"
          trigger={
            <View class={`${CHIP} ${chipFill(!!other())}`} accessibilityLabel={tr('chat.setup.more')} testID="chat-setup-more">
              {other() ? <BrandIcon brand={providerBrand(other()!.id)} size={16} /> : null}
              <Text class={chipText(!!other())}>{other()?.label ?? tr('chat.setup.more')}</Text>
              <Icon name="chevron-down" size={16} tone="muted-foreground" />
            </View>
          }
        />
      </View>
      <If when={recommended()}>
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID="chat-setup-free-note">
          {tr(freeOf(props.id).note)}
        </Text>
      </If>
    </View>
  );
}

/**
 * The composer's own way to a first answer while nothing can answer yet, in three steps where the message is typed:
 * pick a service (the free ones as chips), get and paste its key, pick a model (the service's whole list once the key
 * reads it), connect. On the desktop, a login to Claude Code or Codex made outside the Studio is found again with
 * 再检查一次. Gone as soon as something can answer.
 */
export function KeySetup() {
  const { key, url, model, modelId, typeModel, takeModel, status, busy, id, row, pick, save, empty, keyHint, models, footer, live } = providerForm();
  /** A custom service with no model id kept and no list read from it: step 3 is the id to type, not a list. */
  const typeOnly = () => isCustom(id()) && !row()?.added?.length && !(models()?.live && models()!.models.length);
  const modelField = (label: string) => (
    <TextField
      value={modelId()}
      onChange={typeModel}
      onSubmit={() => !empty() && void save()}
      label={label}
      placeholder={tr('providers.model_id_hint')}
      testID="chat-setup-model-id"
    />
  );
  const rechecking = signal(false);
  void loadProviders();
  const recheck = async () => {
    rechecking.set(true);
    try {
      engines.set(await rpc('list_engines', {}));
      void loadAgentModels(true);
      if (!engines().some((e) => e.ok)) status.set({ ok: false, text: tr('chat.setup.still_none') });
    } catch (e) {
      status.set({ ok: false, text: (e as Error).message });
    } finally {
      rechecking.set(false);
    }
  };
  return (
    <View ref={spot('chat-setup')} class="gap-(--space-4) rounded-(--radius-lg) bg-surface-container-high p-(--space-4)" testID="chat-setup">
      <View class="flex-row items-center gap-(--space-3)">
        <View class="h-8 w-8 items-center justify-center rounded-(--radius-full) bg-primary-container">
          <Icon name="key-round" size={16} tone="on-primary-container" />
        </View>
        <Text class="flex-1 text-(length:--type-title-small) leading-(--type-title-small-line) font-medium text-foreground">{tr('chat.setup.title')}</Text>
      </View>
      <View class="gap-(--space-2)">
        <Step n={1} label={tr('chat.setup.step_service')} />
        <ServiceStep
          id={id()}
          onPick={(p) => {
            pick(p.id);
            if (p.free) model.set(p.free.model);
          }}
        />
        <If when={isCustom(id())}>
          <TextField value={url()} onChange={url.set} label={tr('providers.url')} placeholder={tr('providers.url_hint')} testID="chat-setup-url" />
        </If>
      </View>
      <View class="gap-(--space-2)">
        <View class="h-8 flex-row items-center justify-between gap-(--space-2)">
          <Step n={2} label={row()?.local ? tr('chat.setup.local') : tr('chat.setup.step_key')} />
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
        <If when={!row()?.local} else={<Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{keyHint()}</Text>}>
          <KeyField value={key()} onChange={key.set} onSubmit={() => !empty() && void save()} label="API key" placeholder={keyHint()} testID="chat-setup-key" />
        </If>
      </View>
      <View class="gap-(--space-2)">
        <Step n={3} label={tr('chat.setup.step_model')} />
        <View class="flex-row items-center gap-(--space-2)">
          <View class="min-w-0 flex-1">
            <If
              when={typeOnly()}
              else={
                <OfferPicker
                  field
                  only={id()}
                  testPrefix="chat-setup"
                  provider={id()}
                  model={model() ?? row()?.model ?? row()?.models[0] ?? null}
                  live={live()}
                  footer={footer(models()?.models.length ?? row()?.models.length ?? 0)}
                  onPick={(_, m) => takeModel(m)}
                />
              }
            >
              {modelField(tr('providers.model_id'))}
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
        {/* a custom service with ids kept: they are in the list above, and one more can be added here */}
        <If when={isCustom(id()) && !typeOnly()}>{modelField(tr('providers.add_model_id'))}</If>
      </View>
      <If when={status()}>
        <Text
          class={`text-(length:--type-body-small) leading-(--type-body-small-line) ${status()!.ok ? 'text-foreground' : 'text-destructive'}`}
          testID="chat-setup-status"
        >
          {status()!.text}
        </Text>
      </If>
      {/* signing in to Claude Code or Codex on this computer: none on the web or in the phone app */}
      <If when={!WEB && !inApp()}>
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
