// Settings: what a person sets once and then forgets, kept off the working panels. A screen of its own over the panels
// (they stay as they were behind it): its sections down the left, the chosen one's page on the right. Appearance,
// the colour scheme and the app icon, the language the preview shows, system notifications, the agent new conversations start with, shortcuts,
// project folders and the server, which panels exist, and diagnostics:
// the latest errors with their references and the log packed for a report; the MOGA Hub account (its name and picture,
// and the packages it published); and about MOGA: its code on GitHub and the
// open-source projects it is built on.
import { copyMcpPrompt, desktopMcpUrl } from './agent-access';
import { CloudSyncRow } from './cloud-sync';
import { cleanup, effect, keymap, Scroll, signal, Storage, Text, View, type JSX } from 'nsh';
import { phone } from './phone-mode';
import { Segmented } from '../ui/tabs';
import { Switch } from '../ui/switch';
import { setTabs, tabsPlace } from './tab-layout';
import { KINDS, kindsOff, notifyOn, notifyTest, permission, setKind, setNotify } from '../notify';
import { Picker } from '../ui/select';
import { AssignmentModel, AssignmentThinking, orchestratorOn, OrchestratorSwitch } from './orchestration';
import { BrandIcon, engineBrand, type Brand } from '../ui/brand';
import { TextField } from '../ui/field';
import { Chip } from '../ui/chip';
import { Icon, type IconName } from '../ui/icon';
import { Button, IconButton } from '../ui/button';
import { startGuide } from './guide';
import { DiagnosticsPage } from './diagnostics';
import { BetaPage, beta, betaBuild } from './beta';
import { track } from './consent';
import { spot } from '../ui/spot';
import { rpc, server, DEFAULT_SERVER, WEB } from '../api';
import { ensureEngine } from './engine';
import { defaultEngine, engineLabel, engines, info, lang, loadProject, saveSettings, scheme, sendKey, replySteps } from '../store';
import { launchStyle, setLaunchStyle, type LaunchStyle } from './splash';
import { section, settingsOpen, type Section } from './settings-open';
import { open, panels, subs, toggleSub } from '../panels';
import { Button as Press } from 'nsh/base';
import { actionsOf, choosePreset, custom, presetNow, keyLabel, keysAt, PRESETS, resetScope, setKeys, shown, takenFrom, type Action } from '../shortcuts';
import { CHOICES, SCOPES, slot, type Scope } from '../key-presets';
import { UpdateRow } from './update';
import { DiskCaches } from './settings-caches';
import { HalvesSwitch } from './timeline-halves';
import { resetZoom, STEPS, uiZoom, zoomIn, zoomLabel, zoomOut, ZOOMS } from '../ui/zoom';
import { CAMERA, cameraEnabled, setCameraEnabled } from './camera';
import { ChangelogRow } from './changelog';
import { AppearancePick, LanguagePick, PresetPick, SeedPick } from './setup';
import { AppIconPick, appIconSupported } from './app-icon';
import { enginePreview, setEnginePreview, supportsNativePreview } from './preview-quality';
import { ProviderSettings } from './providers';
import { UsagePage } from './usage';
import { CREDIT_COUNT, Credits, GitHubRow } from './about';
import { SocialPage, SocialStack } from './social';
import { t as tr } from 'nsh/i18n';
import { scopeEffect } from '../scope';
import { AccountPage } from './account';
import { OrgPage } from './orgs';
import { BillingPage } from './billing-page';
import { indexed, loadIndexed } from './home-nav';
import { errorWords } from './error-words';

/** One shortcut in one scope: what it does and its keys; pressing the keys lets the person type others. */
function KeyRow(props: { scope: Scope; a: Action; editing: boolean; onEdit: (on: boolean) => void }) {
  const typed = signal('');
  const problem = signal<string | null>(null);
  const id = () => (props.scope === 'all' ? props.a.id : `${props.scope}-${props.a.id}`);
  const mine = () => custom()[slot(props.scope, props.a.id)] !== undefined;
  const keys = () => keysAt(props.scope, props.a.id);
  const label = () => shown(keys()) ?? (keys() || tr('settings.key_none'));
  return (
    <View class="gap-(--space-1)" testID={`key-${id()}`}>
      <View class="h-10 flex-row items-center gap-(--space-3)">
        <Text class="flex-1 text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{props.a.label}</Text>
        {props.editing ? (
          <View class="w-40">
            <TextField
              value={typed()}
              onChange={(v) => {
                typed.set(v);
                problem.set(null);
              }}
              onSubmit={() => {
                const why = setKeys(props.scope, props.a.id, typed());
                problem.set(why);
                if (!why) props.onEdit(false);
              }}
              autoFocus
              label={tr('settings.key_of', { action: props.a.label })}
              placeholder={keys()}
              testID={`key-input-${id()}`}
            />
          </View>
        ) : (
          <Press
            onPress={() => {
              typed.set('');
              props.onEdit(true);
            }}
            accessibilityLabel={tr('settings.key_change', { action: props.a.label, keys: label() })}
            class="h-8 min-w-12 items-center justify-center rounded-(--radius-sm) bg-muted px-(--space-3) hover:bg-accent"
            testID={`key-edit-${id()}`}
          >
            <Text
              class={`tabular-nums text-(length:--type-label-large) leading-(--type-label-large-line) font-medium ${keys() ? 'text-foreground' : 'text-muted-foreground'}`}
            >
              {label()}
            </Text>
          </Press>
        )}
        {mine() ? (
          <IconButton
            icon="undo-2"
            label={tr('settings.key_reset', { action: props.a.label })}
            size="sm"
            onPress={() => setKeys(props.scope, props.a.id, '')}
            testID={`key-reset-${id()}`}
          />
        ) : (
          <View class="w-8" />
        )}
      </View>
      {problem() ? <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive">{problem()}</Text> : null}
      {props.scope === 'all' && takenFrom(props.a.id) ? (
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID={`key-taken-${id()}`}>
          {tr('settings.key_taken_in', { scope: tr(`settings.keys.${takenFrom(props.a.id)!.scope}`), action: takenFrom(props.a.id)!.action.label })}
        </Text>
      ) : null}
    </View>
  );
}

/** Settings › 快捷键: a search, then a section per scope (everywhere, track compositions, layer compositions, the graph
 * view), each with its preset when it has a choice, its reset to that preset, and its actions with their keys. */
function KeysPage() {
  const editing = signal<string | null>(null);
  const query = signal('');
  const matches = (scope: Scope, a: Action) => {
    const q = query().trim().toLowerCase();
    if (!q) return true;
    const k = keysAt(scope, a.id);
    return a.label.toLowerCase().includes(q) || k.includes(q) || (shown(k) ?? '').toLowerCase().includes(q);
  };
  return (
    <>
      <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('settings.keys_body')}</Text>
      <TextField value={query()} onChange={query.set} label={tr('settings.keys_search')} placeholder={tr('settings.keys_search')} testID="keys-search" />
      {SCOPES.map((scope) => {
        const shownHere = () => actionsOf(scope).filter((a) => matches(scope, a));
        const own = () => Object.keys(custom()).some((k) => k.startsWith(`${scope}:`));
        return shownHere().length ? (
          <Row title={tr(`settings.keys.${scope}`)} body={tr(`settings.keys.${scope}_body`)}>
            {CHOICES[scope] ? (
              <View class="flex-row flex-wrap items-center gap-(--space-3)">
                <Segmented
                  value={presetNow(scope)}
                  onChange={(v) => choosePreset(scope, v)}
                  items={CHOICES[scope]!.map((p) => ({ value: p, label: PRESETS[p]!.name }))}
                  testID={`keys-preset-${scope}`}
                />
                {own() ? (
                  <Button label={tr('settings.keys_reset_preset')} variant="text" size="sm" onPress={() => resetScope(scope)} testID={`keys-reset-${scope}`} />
                ) : null}
              </View>
            ) : null}
            {/* a track composition's clip pressed in its upper or lower half (timeline-halves.tsx) */}
            {scope === 'tracks' ? <HalvesSwitch /> : null}
            <View class="gap-(--space-1)">
              {shownHere().map((a) => (
                <KeyRow scope={scope} a={a} editing={editing() === slot(scope, a.id)} onEdit={(on) => editing.set(on ? slot(scope, a.id) : null)} />
              ))}
            </View>
          </Row>
        ) : null;
      })}
    </>
  );
}

/** How each agent is reached: a subscription one signs in to, or an API key (and whose, when it is not the agent's maker). */
const HOW: Record<string, { via?: Brand; ok: string; missing: string }> = {
  api: {
    get ok() {
      return tr('settings.how.api_ok');
    },
    get missing() {
      return tr('settings.how.api_missing');
    },
  },
  claude: {
    get ok() {
      return tr('settings.how.claude_ok');
    },
    get missing() {
      return tr('settings.how.claude_missing');
    },
  },
  codex: {
    get ok() {
      return tr('settings.how.codex_ok');
    },
    get missing() {
      return tr('settings.how.codex_missing');
    },
  },
  deepseek: {
    via: 'opencode',
    get ok() {
      return tr('settings.how.deepseek_ok');
    },
    get missing() {
      return tr('settings.how.deepseek_missing');
    },
  },
};

function Row(props: { title: string; body?: string; children?: JSX.Element }) {
  return (
    <View class="gap-(--space-3) rounded-(--radius-lg) bg-card p-(--space-5)">
      <View class="gap-(--space-1)">
        <Text class="text-(length:--type-title-small) leading-(--type-title-small-line) font-medium text-foreground">{props.title}</Text>
        {props.body ? <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{props.body}</Text> : null}
      </View>
      {props.children}
    </View>
  );
}

/** Folders kept in sync between computers (or shared): projects in them list in 工程 without opening them first; the
 * Home's sidebar lists the same (home-nav.ts). */
function Folders() {
  const draft = signal('');
  const problem = signal('');
  void loadIndexed();
  const add = async () => {
    const d = draft().trim();
    if (!d) return;
    try {
      indexed.set(await rpc('index_folder', { dir: d }));
      draft.set('');
      problem.set('');
    } catch (e) {
      problem.set(errorWords(e));
    }
  };
  return (
    <View class="gap-(--space-2)">
      {indexed().map((f) => (
        <View class="flex-row items-center gap-(--space-3)">
          <Icon name="folder" size={16} tone="muted-foreground" />
          <Text class="flex-1 truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-foreground">{f}</Text>
          <IconButton
            icon="x"
            label={tr('settings.unindex', { folder: f })}
            size="sm"
            onPress={async () => indexed.set(await rpc('index_folder', { dir: f, remove: true }))}
            testID={`unindex-${f}`}
          />
        </View>
      ))}
      <TextField
        value={draft()}
        onChange={draft.set}
        onSubmit={() => void add()}
        icon="folder-plus"
        label={tr('settings.folder')}
        placeholder={tr('settings.folder_hint')}
        testID="settings-folder"
      />
      <If when={problem()}>
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive">{problem()}</Text>
      </If>
    </View>
  );
}

/** Notifications: one switch for all of them, a test, and one switch per kind of event. */
function NotificationsPage() {
  const tested = signal<'' | 'shown' | 'not_shown'>('');
  return (
    <>
      <Row title={tr('notify.setting')} body={tr('notify.setting_body')}>
        <Switch checked={notifyOn()} onChange={setNotify} label={tr('notify.setting')} testID="settings-notify" />
        <If when={notifyOn() && (permission() === 'denied' || permission() === 'unavailable')}>
          <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID="settings-notify-blocked">
            {tr(permission() === 'denied' ? 'notify.denied' : 'notify.unavailable')}
          </Text>
        </If>
        <View class="flex-row items-center gap-(--space-3)">
          <Button
            label={tr('notify.test')}
            icon="bell"
            variant="tonal"
            size="sm"
            onPress={async () =>
              tested.set(
                (await notifyTest({
                  title: tr('notify.test_title'),
                  body: tr('notify.test_body'),
                }))
                  ? 'shown'
                  : 'not_shown',
              )
            }
            testID="settings-notify-test"
          />
          <If when={tested()}>
            <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID="settings-notify-tested">
              {tr(tested() === 'shown' ? 'notify.test_shown' : 'notify.test_not_shown')}
            </Text>
          </If>
        </View>
      </Row>
      <Row title={tr('notify.kinds')} body={tr('notify.kinds_body')}>
        <View class="gap-(--space-3)">
          {KINDS.map((k) => (
            <View class="flex-row items-center gap-(--space-4)" testID={`notify-kind-${k}`}>
              <View class="flex-1 gap-(--space-1)">
                <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{tr(`notify.kind.${k}`)}</Text>
                <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr(`notify.kind.${k}_body`)}</Text>
              </View>
              <Switch
                checked={!kindsOff().includes(k)}
                disabled={!notifyOn()}
                onChange={(on) => setKind(k, on)}
                label={tr(`notify.kind.${k}`)}
                testID={`settings-notify-${k}`}
              />
            </View>
          ))}
        </View>
      </Row>
    </>
  );
}

export type { Section };
const SECTION_ICONS: [Section, IconName][] = [
  ['appearance', 'palette'],
  ['general', 'sliders-horizontal'],
  ['account', 'user'],
  ['org', 'users'],
  ['billing', 'receipt'],
  ['notifications', 'bell'],
  ['agent', 'bot'],
  ['usage', 'chart-column-stacked'],
  ['keys', 'keyboard'],
  ['projects', 'server'],
  ['panels', 'panels-top-left'],
  ['beta', 'ticket'],
  ['diagnostics', 'wrench'],
  ['about', 'info'],
  // not in the list: the stack of marks at its foot opens it
  ['community', 'users'],
];
export const SECTIONS: { id: Section; title: string; icon: IconName }[] = SECTION_ICONS.map(([id, icon]) => ({
  id,
  icon,
  get title() {
    return tr(`settings.section.${id}`);
  },
}));
/** Sections that are about the open project: left out while none is (Settings from the start screen). */
const PROJECT_ONLY: Section[] = [];
/** Settings › Beta only where it means something: a build that asks for a code, or a computer that holds a pass. */
const betaShown = () => betaBuild() || !!beta()?.unlocked;
export const available = () => SECTIONS.filter((x) => (!!info() || !PROJECT_ONLY.includes(x.id)) && (x.id !== 'beta' || betaShown()));
export { section };
// which pages people open: a usage event, sent only when they said yes to analytics
scopeEffect(() => {
  if (settingsOpen()) track('settings_opened', { section: section() });
});

/** The interface zoom (the desktop): smaller, the level, bigger, and back to actual size. */
function ZoomPick() {
  return (
    <View class="flex-row items-center gap-(--space-2)">
      <IconButton icon="zoom-out" label={tr('shortcut.ui_zoom_out')} size="sm" disabled={uiZoom() <= STEPS[0]!} onPress={zoomOut} testID="settings-zoom-out" />
      <Text class="w-12 text-center tabular-nums text-(length:--type-label-large) leading-(--type-label-large-line) text-foreground" testID="settings-zoom">
        {zoomLabel()}
      </Text>
      <IconButton icon="zoom-in" label={tr('shortcut.ui_zoom_in')} size="sm" disabled={uiZoom() >= STEPS.at(-1)!} onPress={zoomIn} testID="settings-zoom-in" />
      <Button label={tr('shortcut.ui_zoom_reset')} variant="text" size="sm" disabled={uiZoom() === 1} onPress={resetZoom} testID="settings-zoom-reset" />
    </View>
  );
}

const LAUNCHES: { value: LaunchStyle; label: string }[] = (['glide', 'zoom'] as const).map((value) => ({
  value,
  get label() {
    return tr(`settings.launch.${value}`);
  },
}));
const MEMORY_CAPS = [0, 2, 4, 8, 16];
/** The memory cap (ops/memory.ts set_memory), as the engine keeps it in the MOGA home. */
function MemoryPick() {
  const cap = signal<number | null>(null);
  const use = signal<Awaited<ReturnType<typeof read>>['in_use'] | null>(null);
  const read = () => rpc('memory', {});
  void read().then((m) => (cap.set(m.cap), use.set(m.in_use)));
  // what is held moves as things run: read again while the page is shown
  const timer = setInterval(() => void read().then((m) => use.set(m.in_use)), 2000);
  cleanup(() => clearInterval(timer));
  const gb = (n: number) => `${n.toFixed(1)} GB`;
  const line = () => {
    const u = use();
    if (!u) return '';
    const parts = { total: gb(u.total), preview: gb(u.preview), engines: gb(u.engines), rest: gb(u.rest) };
    const now = tr('settings.memory_in_use', parts);
    return u.spare ? `${now}${tr('settings.memory_spare', { spare: gb(u.spare) })}` : now;
  };
  const items = MEMORY_CAPS.map((g) => ({ value: String(g), label: g ? `${g} GB` : tr('settings.memory_auto') }));
  return (
    <View class="gap-(--space-3)">
      <Segmented
        value={String(cap() ?? 0)}
        onChange={(v) => {
          cap.set(Number(v));
          void rpc('set_memory', { gib: Number(v) });
        }}
        items={items}
        testID="settings-memory"
      />
      <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID="settings-memory-use">
        {line()}
      </Text>
    </View>
  );
}
const VARIANTS: { value: string; label: string }[] = (['tonal-spot', 'vibrant', 'fidelity'] as const).map((value) => ({
  value,
  get label() {
    return tr(`settings.variant.${value}`);
  },
}));
export function Page(props: { id: Section }) {
  const address = signal(server());
  switch (props.id) {
    case 'appearance':
      return (
        <>
          <Row title={tr('settings.mode')} body={tr('settings.mode_body')}>
            <AppearancePick />
          </Row>
          <Row title={tr('settings.seed')} body={tr('settings.seed_body')}>
            <SeedPick />
          </Row>
          <Row title={tr('settings.variant')} body={tr('settings.variant_body')}>
            <Segmented
              value={scheme().split('/')[1] ?? 'tonal-spot'}
              onChange={(v) => saveSettings({ scheme: `${scheme().split('/')[0]}/${v}` })}
              items={VARIANTS}
            />
          </Row>
          {ZOOMS ? (
            <Row
              title={tr('settings.zoom')}
              body={tr('settings.zoom_body', {
                in: keyLabel('ui-zoom-in'),
                out: keyLabel('ui-zoom-out'),
                reset: keyLabel('ui-zoom-reset'),
              })}
            >
              <ZoomPick />
            </Row>
          ) : null}
          <Row title={tr('settings.launch')} body={tr('settings.launch_body')}>
            <Segmented value={launchStyle()} onChange={setLaunchStyle} items={LAUNCHES} testID="settings-launch" />
          </Row>
          {appIconSupported() ? (
            <Row title={tr('settings.app_icon')} body={tr('settings.app_icon_body')}>
              <AppIconPick />
            </Row>
          ) : null}
        </>
      );
    case 'account':
      return (
        <>
          <AccountPage Row={Row} go={section.set} />
          <CloudSyncRow Row={Row} />
        </>
      );
    case 'org':
      return <OrgPage go={section.set} />;
    case 'billing':
      return <BillingPage Row={Row} />;
    case 'general':
      return (
        <>
          <Row title={tr('settings.ui_lang')} body={tr('settings.ui_lang_body')}>
            <LanguagePick testID="settings-ui-lang" />
          </Row>
          {/* the preview through MOGA's own engine (a beta): the web version hands its stage the document, which the engine page
              cannot take yet; a desktop always draws with the engine, natively */}
          {WEB || supportsNativePreview ? null : (
            <Row title={tr('settings.engine_preview')} body={tr('settings.engine_preview_body')}>
              <Switch checked={enginePreview()} onChange={setEnginePreview} label={tr('settings.engine_preview')} testID="settings-engine-preview" />
            </Row>
          )}
          {/* the memory MOGA's drawing may take (desktop: the web version can only go by what the browser says it has) */}
          {WEB ? null : (
            <Row title={tr('settings.memory')} body={tr('settings.memory_body')}>
              <MemoryPick />
            </Row>
          )}
          {/* a tab's caches are in the browser's own storage, kept to its limit there */}
          {WEB ? null : (
            <Row title={tr('settings.caches')} body={tr('settings.caches_body')}>
              <DiskCaches />
            </Row>
          )}
          {/* the preview's language is one of the open project's; none open (the start screen), there is none to pick */}
          <If when={info()}>
            <Row title={tr('settings.lang')} body={tr('settings.lang_body')}>
              <Picker
                items={[{ value: '', title: tr('settings.lang_source') }, ...(info()?.langs ?? []).map((l) => ({ value: l, title: l }))]}
                value={lang() ?? ''}
                onChange={(v) => saveSettings({ lang: v || null })}
                label={tr('settings.lang')}
                outlined
                testID="settings-lang"
              />
            </Row>
          </If>
          {/* the guide runs in a project */}
          <If when={info()}>
            <Row title={tr('settings.guide')} body={tr('settings.guide_body')}>
              <Button
                label={tr('settings.start')}
                icon="mouse-pointer-click"
                variant="tonal"
                size="sm"
                onPress={() => {
                  settingsOpen.set(false);
                  startGuide();
                }}
                testID="settings-guide"
              />
            </Row>
          </If>
          <Row title={tr('settings.update')} body={tr('settings.update_body')}>
            <UpdateRow />
          </Row>
          <Row title={tr('changelog.title')} body={tr('changelog.row_body')}>
            <ChangelogRow />
          </Row>
        </>
      );
    case 'notifications':
      return <NotificationsPage />;
    case 'agent':
      return (
        <>
          <Row title={tr('agent_access.choice')} body={tr('agent_access.help')}>
            <If when={desktopMcpUrl()}>
              <Button label={tr('agent_access.copy')} variant="outlined" onPress={() => void copyMcpPrompt()} />
            </If>
          </Row>
          <Row title={tr('settings.providers')} body={tr('settings.providers_body')}>
            <ProviderSettings />
          </Row>
          <Row title={tr('settings.engine')} body={tr('settings.engine_body')}>
            <Picker
              items={engines().map((e) => ({
                value: e.id,
                title: e.ok ? engineLabel(e) : tr('settings.unavailable', { name: engineLabel(e) }),
                disabled: !e.ok,
                brand: engineBrand(e),
              }))}
              value={defaultEngine() ?? engines().find((e) => e.ok)?.id ?? null}
              placeholder="Agent"
              onChange={(v) => saveSettings({ engine: v as never })}
              label={tr('settings.engine')}
              outlined
              testID="settings-engine"
            />
          </Row>
          <Row title={tr('settings.orchestrator')} body={tr('settings.orchestrator_body')}>
            <OrchestratorSwitch />
          </Row>
          <If when={orchestratorOn()}>
            <Row title={tr('settings.assign_model')} body={tr('settings.assign_model_body')}>
              <AssignmentModel />
            </Row>
            <Row title={tr('settings.assign_thinking')} body={tr('settings.assign_thinking_body')}>
              <AssignmentThinking />
            </Row>
          </If>
          {/* a phone's keyboard has no Ctrl or ⌘: its return key adds a line, the send button sends */}
          <If when={!phone()}>
            <Row title={tr('settings.send_key')} body={tr('settings.send_key_body')}>
              <Segmented
                value={sendKey()}
                items={[
                  { value: 'enter', label: keymap.label('enter') },
                  { value: 'mod-enter', label: keymap.label('mod+enter') },
                ]}
                onChange={(v) => saveSettings({ send: v })}
              />
            </Row>
          </If>
          <Row title={tr('settings.reply_steps')} body={tr('settings.reply_steps_body')}>
            <Segmented
              value={replySteps()}
              items={[
                { value: 'list', label: tr('settings.reply_steps_list') },
                { value: 'groups', label: tr('settings.reply_steps_groups') },
              ]}
              onChange={(v) => saveSettings({ steps: v })}
              testID="settings-reply-steps"
            />
          </Row>
          <Row title={tr('settings.connect')} body={tr('settings.connect_body')}>
            {engines().map((e) => {
              const how = HOW[e.id];
              return (
                <View class="flex-row items-center gap-(--space-3)" testID={`connect-${e.id}`}>
                  <BrandIcon brand={engineBrand(e)} size={24} />
                  <View class="flex-1">
                    <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{engineLabel(e)}</Text>
                    <View class="flex-row items-center gap-(--space-1)">
                      {how?.via ? <BrandIcon brand={how.via} size={16} tone="muted-foreground" /> : null}
                      <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
                        {e.ok ? how?.ok : how?.missing}
                      </Text>
                    </View>
                  </View>
                  <Icon name={e.ok ? 'check' : 'circle-exclamation-point'} size={18} tone={e.ok ? 'good-strong' : 'muted-foreground'} />
                </View>
              );
            })}
          </Row>
        </>
      );
    case 'usage':
      return <UsagePage />;
    case 'beta':
      return <BetaPage />;
    case 'diagnostics':
      return <DiagnosticsPage />;
    case 'community':
      return (
        <>
          <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">{tr('settings.community.body')}</Text>
          <SocialPage />
        </>
      );
    case 'about':
      return (
        <>
          <Row title={tr('settings.about.github')} body={tr('settings.about.github_body')}>
            <GitHubRow />
          </Row>
          <Row title={tr('settings.about.credits')} body={tr('settings.about.credits_body', { n: CREDIT_COUNT })}>
            <Credits />
          </Row>
        </>
      );
    case 'keys':
      return <KeysPage />;
    case 'projects':
      return (
        <>
          <Row title={tr('settings.folders')} body={tr('settings.folders_body')}>
            {WEB ? (
              <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID="folders-desktop-only">
                {tr('web.folders_desktop_only')}
              </Text>
            ) : (
              <Folders />
            )}
          </Row>
          <Row title={tr('settings.server')} body={tr('settings.server_body', { server: DEFAULT_SERVER })}>
            <TextField
              value={address()}
              onChange={address.set}
              onSubmit={() => {
                const typed = address().trim();
                if (typed) {
                  server.set(typed);
                  void Storage.setItem('moga.server', typed);
                  void loadProject();
                } else
                  void Storage.removeItem('moga.server')
                    .then(ensureEngine)
                    .then(() => loadProject());
              }}
              label={tr('settings.server_address')}
              placeholder={DEFAULT_SERVER}
              testID="settings-server"
            />
          </Row>
          <Row title={tr('settings.update')} body={tr('settings.update_body')}>
            <UpdateRow />
          </Row>
        </>
      );
    case 'panels':
      return (
        <>
          <Row title={tr('settings.layout')} body={tr('settings.layout_body')}>
            <PresetPick />
          </Row>
          <Row title={tr('settings.tabs')} body={tr('settings.tabs_body')}>
            <Segmented
              value={tabsPlace()}
              items={[
                { value: 'left', label: tr('settings.tabs_left') },
                { value: 'right', label: tr('settings.tabs_right') },
              ]}
              onChange={(v) => setTabs({ place: v })}
              testID="settings-tabs"
            />
          </Row>
          <Row title={tr('settings.camera')} body={tr('settings.camera_body')}>
            <Segmented
              value={cameraEnabled() ? 'on' : 'off'}
              items={[
                { value: 'off', label: tr('settings.camera_off') },
                { value: 'on', label: tr('settings.camera_on') },
              ]}
              onChange={(v) => {
                setCameraEnabled(v === 'on');
                // turned on from here, it opens on the panels
                if (v === 'on') {
                  settingsOpen.set(false);
                  open(CAMERA);
                }
              }}
              testID="settings-camera"
            />
          </Row>
          <Row title={tr('settings.section.panels')} body={tr('settings.panels_body')}>
            <View class="gap-(--space-2)">
              {panels().map((p) => (
                <View class="h-10 flex-row items-center gap-(--space-3)">
                  <Icon name={p.icon} size={18} tone="muted-foreground" />
                  <Text class="flex-1 text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{p.title}</Text>
                  {p.place === 'sub' ? (
                    <Chip label={subs()[p.id] ? tr('settings.shown') : tr('settings.hidden')} selected={!!subs()[p.id]} onPress={() => toggleSub(p.id)} />
                  ) : null}
                </View>
              ))}
            </View>
          </Row>
        </>
      );
  }
}

/** Settings over the panels: its sections down the left (an M3 navigation drawer), the chosen one's page on the right. */
export function SettingsScreen() {
  // from the start screen, a section about the project is not there to show: Appearance instead, and the section picked
  // again once a project is open
  const shown = (): Section => (!info() && PROJECT_ONLY.includes(section()) ? 'appearance' : section());
  const title = () => SECTIONS.find((x) => x.id === shown())!.title;
  // Esc leaves, as the rail's 关闭 and the page's back arrow do
  effect(() => keymap.bind({ escape: () => settingsOpen.set(false) }, { when: 'always' }));
  // a page of its own over everything right of the rail: one solid surface (nothing of the panels shows through), its
  // sections down the left, the section's page on the right
  return (
    <View class="absolute inset-0 flex-row overflow-hidden rounded-(--radius-lg) bg-surface-container-low" testID="settings-screen">
      <View class="w-64 min-h-0 p-(--space-3) pb-0">
        <View class="flex-row items-center gap-(--space-1) pb-(--space-3) pt-(--space-1)">
          <IconButton icon="chevron-left" label={tr('settings.back')} onPress={() => settingsOpen.set(false)} testID="settings-close" />
          <Text class="text-(length:--type-title-large) leading-(--type-title-large-line) font-semibold text-foreground">{tr('settings.title')}</Text>
        </View>
        {/* the sections scroll when the window is too short for all of them, the title and back arrow stay */}
        <Scroll class="min-h-0 flex-1" contentClass="gap-(--space-1) pb-(--space-3)" testID="settings-nav">
          {available()
            .filter((x) => x.id !== 'community')
            .map((x) => (
              <Press
                ref={spot(`settings-nav-${x.id}`, () => () => section.set(x.id))}
                onPress={() => section.set(x.id)}
                selected={shown() === x.id}
                accessibilityLabel={x.title}
                class="group h-14 flex-row items-center gap-(--space-4) rounded-(--radius-full) px-(--space-5) hover:bg-accent selected:bg-secondary-container"
                testID={`settings-nav-${x.id}`}
              >
                <Icon name={x.icon} size={20} tone={shown() === x.id ? 'on-secondary-container' : 'muted-foreground'} />
                <Text class="text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-muted-foreground group-selected:text-on-secondary-container">
                  {x.title}
                </Text>
              </Press>
            ))}
        </Scroll>
        {/* where MOGA's people are: their marks stacked at the foot, under the sections, always in view */}
        <View class="pb-(--space-3)">
          <SocialStack selected={shown() === 'community'} onPress={() => section.set('community')} />
        </View>
      </View>
      <View class="min-h-0 flex-1 overflow-hidden rounded-(--radius-lg) bg-surface-container-lowest my-(--space-3) mr-(--space-3)">
        <View class="h-(--panel-header) shrink-0 flex-row items-center px-(--space-6)">
          <Text class="flex-1 text-(length:--type-title-medium) leading-(--type-title-medium-line) font-semibold text-foreground">{title()}</Text>
        </View>
        <Scroll class="min-h-0 flex-1" contentClass="max-w-3xl gap-(--space-3) px-(--space-6) pb-(--space-6)" testID="settings">
          {shown() ? <Page id={shown()} /> : null}
        </Scroll>
      </View>
    </View>
  );
}
