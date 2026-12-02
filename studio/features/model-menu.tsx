// The composer's model: a concrete model to answer with, never just a product. As Tobs' model menu does, Claude Code's
// and Codex's models are listed as their logins list them, each group saying whether a subscription (its plan) or an
// API key pays for it, and then every model of each service there is a key for, always on that key. One field to
// type into filters them all; Up and Down move, Return takes one. The button says the model's short name beside its
// maker's mark (only the mark where the composer is narrow), the model in full and who serves it in its tooltip.
import { computed, signal, Text, View } from 'nsh';
import { Command, Popover, type CommandItem } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import type { Engine, ModelGroup, Pick } from '../api';
import { BrandIcon, brandOf, engineBrand, shortModelName, type Brand } from '../ui/brand';
import { Hint } from '../ui/button';
import { Icon } from '../ui/icon';
import { spot } from '../ui/spot';
import { agentModels, engineLabel, engines, loadAgentModels, nextEngine, nextPick, sendingPick, sendingTo } from '../store';
import { scopedComputed } from '../scope';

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

export function ModelMenu(props: { compact?: boolean; label: string; testID?: string }) {
  const open = signal(false);
  const query = signal('');
  const take = (id: string) => {
    const { engine, pick } = fromRow(id);
    nextEngine.set(engine);
    nextPick.set(pick);
    open.set(false);
  };
  // the guide and tests pick a row without opening the menu, as a press on it would
  const at = spot(props.testID, undefined, { choose: (v) => take(v) });
  const rows = computed(() => {
    const groups = agentModels() ?? [];
    const chosen = answering()?.row;
    return groups.flatMap((g): CommandItem[] => {
      const heading = groupHeading(g);
      if (!g.ok || !g.models.length)
        return [{ id: rowId(g.engine, g.provider), label: g.ok ? tr('chat.models_none') : g.detail, group: heading, disabled: true }];
      return g.models.map((m) => {
        const id = rowId(g.engine, g.engine === 'api' ? g.provider : '', m.id);
        return {
          id,
          label: m.name ?? m.id,
          // a pasted id, the service's name and how it is paid for find it too
          keywords: [m.id, g.label, heading],
          group: heading,
          checked: id === chosen,
        };
      });
    });
  });
  const info = (id: string) => {
    const { engine, pick } = fromRow(id);
    const g = (agentModels() ?? []).find((x) => x.engine === engine && (engine !== 'api' || x.provider === pick.provider));
    const m = g?.models.find((x) => x.id === pick.model);
    return { g, m };
  };
  return (
    <Popover
      class="min-w-0 shrink"
      open={open()}
      onOpenChange={({ open: o }) => {
        open.set(o);
        if (o) void loadAgentModels();
        else query.set('');
      }}
      placement="top"
      align="end"
      offset={6}
      popupClass="w-96 rounded-(--radius) bg-surface-container-highest p-(--space-2) shadow-lg"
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
    >
      <Command
        items={rows()}
        query={query()}
        onQueryChange={({ query: q }) => query.set(q)}
        onSelect={({ id }) => take(id)}
        onCancel={() => open.set(false)}
        autoFocus
        loading={agentModels() === null}
        placeholder={tr('chat.models_search')}
        accessibilityLabel={props.label}
        searchAccessibilityLabel={tr('chat.models_search')}
        testID={props.testID ? `${props.testID}-menu` : undefined}
        searchBarClass="h-10 flex-row items-center gap-(--space-2) rounded-(--radius-sm) bg-muted px-(--space-3) mb-(--space-2)"
        searchPrefix={<Icon name="search" size={16} tone="muted-foreground" />}
        searchClass="flex-1 h-10 text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground placeholder:text-muted-foreground"
        listClass="max-h-96"
        groupClass="px-(--space-3) pt-(--space-3) pb-(--space-1)"
        separator={false}
        itemClass="group rounded-(--radius-sm) px-(--space-3) py-(--space-2) focus:bg-secondary-container disabled:opacity-60"
        renderGroup={(h) => {
          const g = (agentModels() ?? []).find((x) => groupHeading(x) === h.heading);
          return (
            <View class="flex-row items-center gap-(--space-2)">
              {g ? (
                <BrandIcon brand={g.engine === 'api' ? brandOf({ provider: g.provider }) : engineBrand({ id: g.engine, label: g.label })} size={16} />
              ) : null}
              <Text class="truncate text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground">{h.heading}</Text>
            </View>
          );
        }}
        renderItem={(e) => {
          const { g, m } = info(e.id);
          const id = fromRow(e.id).pick.model;
          return (
            <View class="flex-row items-center gap-(--space-3)">
              {g && id ? (
                <BrandIcon brand={modelBrand(g, id, m?.name)} size={18} />
              ) : (
                <Icon name="circle-exclamation-point" size={18} tone="muted-foreground" />
              )}
              <View class="min-w-0 flex-1">
                <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground group-checked:font-semibold group-checked:text-primary">
                  {e.label}
                </Text>
                {m && m.name && m.name !== m.id ? (
                  <Text class="truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{m.id}</Text>
                ) : null}
              </View>
              {e.checked ? <Icon name="check" size={18} tone="primary" /> : null}
            </View>
          );
        }}
        empty={
          <Text class="px-(--space-3) py-(--space-2) text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
            {agentModels() === null ? tr('chat.models_loading') : tr('chat.models_none')}
          </Text>
        }
      />
    </Popover>
  );
}
