// Orchestration in Settings: whether the Studio offers orchestrators at all (an experimental mode, off by default: a
// conversation is one chat), and for their assignments the model they answer with (the orchestrator's own unless one
// is chosen) and how much they think. Kept in the MOGA home by `orchestration` / `set_orchestration`.
import { signal } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { rpc } from '../api';
import type { Orchestration } from '../../core/settings-rpc.ts';
import type { RpcInput } from '../../core/operation-rpc.ts';
import { ENGINE } from '../../core/chat-rpc.ts';
import { agentModels, loadAgentModels } from '../store';
import { brandOf, shortModelName } from '../ui/brand';
import { Picker } from '../ui/select';
import { Segmented } from '../ui/tabs';
import { Switch } from '../ui/switch';

const SAME = 'same';
const SEP = '\u0001';
const kept = signal<Orchestration | null>(null);
let asked = false;
const load = () => {
  if (asked) return;
  asked = true;
  void rpc('orchestration', {})
    .then((r) => kept.set(r))
    .catch(() => kept.set({}));
};
const save = (input: RpcInput<'set_orchestration'>) =>
  rpc('set_orchestration', input)
    .then((r) => kept.set(r))
    .catch(() => undefined);

/** Whether orchestrators are offered: the header's button to start one, and their settings. */
export function orchestratorOn(): boolean {
  load();
  return !!kept()?.on;
}

/** The switch for the experimental orchestrator mode. */
export function OrchestratorSwitch() {
  return <Switch checked={orchestratorOn()} onChange={(on) => void save({ on })} label={tr('settings.orchestrator')} testID="settings-orchestrator" />;
}

/** The model new assignments answer with: the orchestrator's own (the default), or any model of a service with a key. */
export function AssignmentModel() {
  load();
  void loadAgentModels();
  const items = () => [
    { value: SAME, title: tr('settings.assign_same') },
    ...(agentModels() ?? [])
      // a model service with a key, Claude Code or Codex on the person's login
      .filter((g) => (g.engine === 'api' || g.engine === 'claude' || g.engine === 'codex') && g.ok)
      .flatMap((g) =>
        g.models.map((m) => ({
          value: [g.engine, g.engine === 'api' ? (g.provider ?? '') : '', m.id].join(SEP),
          title: `${m.name ?? m.id} · ${g.label}`,
          short: shortModelName(m.name ?? m.id),
          brand: brandOf({ model: m.name ?? m.id, provider: g.engine === 'api' ? g.provider : g.engine }),
        })),
      ),
  ];
  const value = () => {
    const a = kept()?.assignments;
    return a?.model ? [a.engine ?? 'api', a.provider ?? '', a.model].join(SEP) : SAME;
  };
  return (
    <Picker
      items={items()}
      value={value()}
      onChange={(v) => {
        if (v === SAME) return void save({ same: true });
        const [id, provider, model] = v.split(SEP);
        const engine = ENGINE.enum.find((e) => e === id);
        if (engine) void save({ engine, ...(provider ? { provider } : {}), model });
      }}
      label={tr('settings.assign_model')}
      outlined
      wide
      testID="settings-assign-model"
    />
  );
}

/** How much assignments think: the model's default, off, low, medium or high. */
export function AssignmentThinking() {
  load();
  return (
    <Segmented
      value={kept()?.assignments?.thinking ?? 'default'}
      items={(['default', 'off', 'low', 'medium', 'high'] as const).map((v) => ({ value: v, label: tr(`settings.thinking_${v}`) }))}
      onChange={(v) => void save({ thinking: v })}
      testID="settings-assign-thinking"
    />
  );
}
