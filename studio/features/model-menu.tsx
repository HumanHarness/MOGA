// The composer's model: a concrete model to answer with, never just a product, picked in the same picker as Settings'
// model service (model-picker.tsx): the makers down the left, their models on the right. Claude Code's and Codex's
// models are listed as their logins list them, each saying whether a subscription (its plan) or an API key pays for
// it, and every model of each service there is a key for, always on that key. The web version leaves Claude Code and
// Codex out: they answer only from the desktop app, on this computer's logins. The button says the model's short name
// beside its maker's mark (only the mark where the composer is narrow), the model in full and who serves it in its
// tooltip.
import { computed, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { WEB, type Engine, type ModelGroup, type Pick } from '../api';
import { BrandIcon, brandOf, engineBrand, shortModelName, type Brand } from '../ui/brand';
import { Hint } from '../ui/button';
import { spot } from '../ui/spot';
import { agentModels, engineLabel, uiLocale, engines, loadAgentModels, nextEngine, nextPick, sendingPick, sendingTo } from '../store';
import { scopedComputed } from '../scope';
import { bareModel, bareName, ModelPicker, OTHER, type PickerRow } from './model-picker';
import { holding, limitTag } from './model-limit';

const SEP = '\u0001';
/** A row's id: the engine, the service (api), the model. */
const rowId = (engine: string, provider = '', model = '') => [engine, provider, model].join(SEP);
const fromRow = (id: string) => {
  const [engine, provider, model] = id.split(SEP) as [Engine['id'], string, string];
  return { engine, pick: { ...(model ? { model } : {}), ...(provider ? { provider } : {}) } as Pick };
};

/** Who serves a group, as its heading says it: "Claude Code · 订阅 · max", "Codex · API", "OpenRouter · API". */
export const groupHeading = (g: ModelGroup) =>
  `${g.label} · ${
    g.billing === 'subscription'
      ? g.plan
        ? tr('chat.billing_plan', { plan: g.plan })
        : tr('chat.billing_subscription')
      : g.billing === 'key'
        ? tr('chat.billing_key')
        : ''
  }`.replace(/ · $/, '');
/** A model's mark: its maker's (Opus is Claude's, gpt-5.5 OpenAI's), else the engine's or the service's. */
const modelBrand = (g: ModelGroup, id: string, name?: string): Brand | undefined =>
  brandOf({ model: name ?? id }) ?? brandOf({ model: id, provider: g.provider ?? g.engine }) ?? engineBrand({ id: g.engine, label: g.label });

/** The group a choice falls in: the engine's own, or for the api engine its service's (the active one when none). */
const groupOf = (groups: ModelGroup[], engine: string | null, pick: Pick) =>
  groups.find((g) => g.engine === engine && (engine !== 'api' || (pick.provider ? g.provider === pick.provider : g.active)));

/** What the composer answers with now: its model's id and name, its mark, and who serves it. */
export const answering = scopedComputed(() => {
  let engine = sendingTo();
  let pick = sendingPick();
  if (engine === 'deepseek') {
    // DeepSeek on OpenCode Go's key from the environment: the same model as OpenCode Go's group lists
    const e = engines().find((x) => x.id === 'deepseek');
    engine = 'api';
    pick = { provider: 'opencode-go', model: pick.model ?? /\(([^)]+)\)/.exec(e?.label ?? '')?.[1] ?? 'deepseek-v4.1-flash' };
  }
  const g = groupOf(agentModels() ?? [], engine, pick);
  const id = pick.model ?? (g?.engine === 'api' ? (g.model ?? undefined) : g?.models.find((m) => m.isDefault)?.id);
  const m = g?.models.find((x) => x.id === id);
  if (!g || !id) {
    // not listed yet (Claude Code still answering), or an engine with no list (DeepSeek on OpenCode Go)
    const e = engines().find((x) => x.id === engine);
    return e ? { row: rowId(e.id), name: engineLabel(e), short: engineLabel(e), full: engineLabel(e), brand: engineBrand(e) } : null;
  }
  const name = m?.name ?? id;
  return {
    row: rowId(g.engine, g.engine === 'api' ? g.provider : '', id),
    name,
    short: g.engine === 'api' ? shortModelName(name) : name,
    full: `${name} · ${groupHeading(g)}`,
    brand: modelBrand(g, id, m?.name),
  };
});

/** What answered a reply, said as the composer's model button says it: the model's maker's mark and its short name, the
 * model in full and who served it in the tooltip. A reply that names no model says its engine (DeepSeek on OpenCode
 * Go names the model in its label). */
export function repliedWith(m: { engine?: string; model?: string; provider?: string }, engineName: string) {
  const e = engines().find((x) => x.id === m.engine);
  const model = m.model ?? (m.engine === 'deepseek' ? /\(([^)]+)\)/.exec(e?.label ?? '')?.[1] : undefined);
  const engineMark = engineBrand({ id: m.engine ?? '', label: e?.label ?? engineName });
  if (!model) return { brand: engineMark, short: engineName, full: engineName };
  const g = (agentModels() ?? []).find((x) => x.engine === m.engine && (m.engine !== 'api' || !m.provider || x.provider === m.provider));
  const listed = g?.models.find((x) => x.id === model);
  const name = listed?.name ?? model;
  return {
    brand: (g ? modelBrand(g, model, listed?.name) : undefined) ?? brandOf({ model: name, provider: m.provider }) ?? engineMark,
    // Claude Code's and Codex's own names for their models are short already, as the composer shows them
    short: listed?.name && m.engine !== 'api' ? listed.name : shortModelName(bareName(name)),
    full: `${name} · ${g ? groupHeading(g) : engineName}`,
  };
}

export function ModelMenu(props: { compact?: boolean; label: string; testID?: string }) {
  const take = (id: string) => {
    const { engine, pick } = fromRow(id);
    nextEngine.set(engine);
    nextPick.set(pick);
  };
  // the guide and tests pick a row without opening the menu, as a press on it would
  const at = spot(props.testID, undefined, { choose: (v) => take(v) });
  const rows = computed(() =>
    (agentModels() ?? []).flatMap((g): PickerRow[] => {
      // a login on this computer is the desktop app's: the web version cannot answer with it
      if (WEB && g.engine !== 'api') return [];
      // a service is always on its key, so its name says enough; a login says whether its plan or a key pays
      const heading = g.engine === 'api' ? g.label : groupHeading(g);
      const serviceBrand = g.engine === 'api' ? brandOf({ provider: g.provider }) : engineBrand({ id: g.engine, label: g.label });
      // a login that is not ready, or a service that lists nothing: under its own mark, saying why
      if (!g.ok || !g.models.length)
        return [
          {
            id: rowId(g.engine, g.provider),
            label: g.ok ? tr('chat.models_none') : g.detail,
            family: serviceBrand ?? OTHER,
            brand: serviceBrand,
            service: heading,
            serviceBrand,
            disabled: true,
          },
        ];
      return g.models.map((m) => {
        const brand = modelBrand(g, m.id, m.name);
        return {
          id: rowId(g.engine, g.engine === 'api' ? g.provider : '', m.id),
          label: g.engine === 'api' ? (m.name ? bareName(m.name) : bareModel(m.id)) : (m.name ?? m.id),
          family: brand ?? OTHER,
          brand,
          service: heading,
          serviceBrand,
          // a pasted id and the service's own name for it find it too
          keywords: [m.id, m.name ?? '', g.label],
          fav: `${g.engine === 'api' ? g.provider : g.engine}/${m.id}`,
          ...(holding(m.limit) ? { limit: limitTag(m.limit!, uiLocale()) } : {}),
        };
      });
    }),
  );
  return (
    <ModelPicker
      class="min-w-0 shrink"
      rows={rows()}
      chosen={answering()?.row ?? null}
      onPick={take}
      onOpenChange={(o) => {
        if (o) void loadAgentModels();
      }}
      placement="top"
      align="end"
      loading={agentModels() === null}
      label={props.label}
      placeholder={tr('chat.setup.search')}
      empty={agentModels() === null ? tr('chat.models_loading') : tr('chat.models_none')}
      testPrefix={props.testID ?? 'model'}
      menuTestID={props.testID ? `${props.testID}-menu` : undefined}
      trigger={
        <View
          ref={at}
          testID={props.testID}
          accessibilityLabel={props.label}
          class={`h-9 min-w-0 shrink flex-row items-center gap-(--space-2) rounded-(--radius-full) hover:bg-accent ${props.compact ? 'w-9 justify-center' : 'pr-(--space-4) pl-(--space-4)'}`}
          tooltip={<Hint>{answering()?.full ?? props.label}</Hint>}
        >
          {/* made again as the model changes: the mark is drawn once per brand */}
          {answering() ? <BrandIcon brand={answering()!.brand} size={18} /> : <BrandIcon size={18} />}
          {props.compact ? null : (
            <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">
              {answering()?.short ?? tr('chat.pick_model')}
            </Text>
          )}
        </View>
      }
    />
  );
}
