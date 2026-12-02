// Settings: what a person sets once and then forgets, kept off the working panels. A screen of its own over the panels
// (they stay as they were behind it): its sections down the left, the chosen one's page on the right. Appearance and
// the colour scheme, the language the preview shows, the agent new conversations start with, shortcuts, rating
// dimensions, project folders and the server, which panels exist (MOGA's own and the project's plugins), and diagnostics:
// the latest errors with their references and the log packed for a report.
import { effect, keymap, Scroll, signal, Storage, Text, View, type JSX } from 'nsh';
import { Segmented } from '../ui/tabs';
import { Picker } from '../ui/select';
import { BrandIcon, engineBrand, type Brand } from '../ui/brand';
import { TextField } from '../ui/field';
import { Chip } from '../ui/chip';
import { Icon, type IconName } from '../ui/icon';
import { Button, IconButton } from '../ui/button';
import { startGuide } from './guide';
import { DiagnosticsPage } from './diagnostics';
import { spot } from '../ui/spot';
import { op, server, DEFAULT_SERVER, WEB } from '../api';
import {
  afterSaying,
  defaultEngine,
  dimensions,
  engineLabel,
  engines,
  info,
  lang,
  loadProject,
  mode,
  refresh,
  saveSettings,
  scheme,
  sendKey,
  setAfterSaying,
  type AfterSaying,
  uiLang,
} from '../store';
import themes from '../themes.json';
import { open, panels, subs, toggleSub } from '../panels';
import { Button as Press } from 'nsh/base';
import { ACTIONS, custom, keysOf, setKeys, shown, type Action } from '../shortcuts';
import { UpdateRow } from './update';
import { CAMERA, cameraEnabled, setCameraEnabled } from './camera';
import { ChangelogRow } from './changelog';
import { AFTER } from './feedback';
import { AppearancePick, PresetPick } from './setup';
import { ProviderSettings } from './providers';
import { UsagePage } from './usage';
import { t as tr } from 'nsh/i18n';

/** One shortcut: what it does and its keys; pressing the keys lets the person type others. */
function KeyRow(props: { a: Action; editing: boolean; onEdit: (on: boolean) => void }) {
  const typed = signal('');
  const problem = signal<string | null>(null);
  const mine = () => custom()[props.a.id] !== undefined;
  return (
    <View class="gap-(--space-1)" testID={`key-${props.a.id}`}>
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
                const why = setKeys(props.a.id, typed());
                problem.set(why);
                if (!why) props.onEdit(false);
              }}
              autoFocus
              label={tr('settings.key_of', { action: props.a.label })}
              placeholder={keysOf(props.a)}
              testID={`key-input-${props.a.id}`}
            />
          </View>
        ) : (
          <Press
            onPress={() => {
              typed.set('');
              props.onEdit(true);
            }}
            accessibilityLabel={tr('settings.key_change', { action: props.a.label, keys: shown(keysOf(props.a)) ?? keysOf(props.a) })}
            class="h-8 min-w-12 items-center justify-center rounded-(--radius-sm) bg-muted px-(--space-3) hover:bg-accent"
            testID={`key-edit-${props.a.id}`}
          >
            <Text class="tabular-nums text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-foreground">
              {shown(keysOf(props.a)) ?? keysOf(props.a)}
            </Text>
          </Press>
        )}
        {mine() ? (
          <IconButton icon="undo-2" label={tr('settings.key_reset', { action: props.a.label })} size="sm" onPress={() => setKeys(props.a.id, '')} />
        ) : (
          <View class="w-8" />
        )}
      </View>
      {problem() ? <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive">{problem()}</Text> : null}
    </View>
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
    ok: 'API key · OpenCode Go',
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

/** Folders kept in sync between computers (or shared): projects in them list in 工程 without opening them first. */
const indexed = signal<string[]>([]);
const loadIndexed = () => op<string[]>('indexed_folders').then(indexed.set, () => indexed.set([]));
function Folders() {
  const draft = signal('');
  const problem = signal('');
  void loadIndexed();
  const add = async () => {
    const d = draft().trim();
    if (!d) return;
    try {
      indexed.set(await op<string[]>('index_folder', { dir: d }));
      draft.set('');
      problem.set('');
    } catch (e) {
      problem.set((e as Error).message);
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
            onPress={async () => indexed.set(await op<string[]>('index_folder', { dir: f, remove: true }))}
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

/** Whether Settings is showing, over the panels. */
export const settingsOpen = signal(false);
export type Section = 'appearance' | 'general' | 'agent' | 'usage' | 'keys' | 'rating' | 'projects' | 'panels' | 'diagnostics';
const SECTION_ICONS: [Section, IconName][] = [
  ['appearance', 'palette'],
  ['general', 'sliders-horizontal'],
  ['agent', 'bot'],
  ['usage', 'chart-column-stacked'],
  ['keys', 'keyboard'],
  ['rating', 'star'],
  ['projects', 'server'],
  ['panels', 'panels-top-left'],
  ['diagnostics', 'wrench'],
];
export const SECTIONS: { id: Section; title: string; icon: IconName }[] = SECTION_ICONS.map(([id, icon]) => ({
  id,
  icon,
  get title() {
    return tr(`settings.section.${id}`);
  },
}));
export const section = signal<Section>('appearance');

const SEEDS: { id: string; title: string }[] = ['classic-blue', 'mist-purple', 'forest-green', 'warm-amber'].map((id) => ({
  id,
  get title() {
    return tr(`settings.seed.${id}`);
  },
}));
const VARIANTS: { value: string; label: string }[] = ['tonal-spot', 'vibrant', 'fidelity'].map((value) => ({
  value,
  get label() {
    return tr(`settings.variant.${value}`);
  },
}));
const SCHEMES = themes.schemes as Record<string, { light: Record<string, string>; dark: Record<string, string> }>;

/** A seed colour to pick: its primary over its container in the variant chosen, one hue told apart by lightness. */
function Swatch(props: { seed: string; title: string }) {
  const variant = () => scheme().split('/')[1] ?? 'tonal-spot';
  const id = () => `${props.seed}/${variant()}`;
  const c = () => SCHEMES[id()]![mode()];
  const on = () => scheme().startsWith(props.seed + '/');
  return (
    <Press
      onPress={() => saveSettings({ scheme: id() })}
      selected={on()}
      accessibilityLabel={tr('settings.seed_label', { name: props.title })}
      class={`group items-center gap-(--space-2) rounded-(--radius-lg) p-(--space-3) hover:bg-accent ${on() ? 'bg-secondary-container' : ''}`}
      testID={`scheme-${props.seed}`}
    >
      <View class="h-14 w-14 overflow-hidden rounded-(--radius-full)" style={{ backgroundColor: c()['primary-container'] }}>
        <View class="flex-1" style={{ backgroundColor: c()['primary'] }} />
        <View class="flex-1" style={{ backgroundColor: c()['primary-container'] }} />
      </View>
      <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-foreground">{props.title}</Text>
    </Press>
  );
}

function Page(props: { id: Section }) {
  const address = signal(server());
  const dimension = signal('');
  const editingKey = signal<string | null>(null);
  switch (props.id) {
    case 'appearance':
      return (
        <>
          <Row title={tr('settings.mode')} body={tr('settings.mode_body')}>
            <AppearancePick />
          </Row>
          <Row title={tr('settings.seed')} body={tr('settings.seed_body')}>
            <View class="flex-row flex-wrap gap-(--space-2)">
              {SEEDS.map((x) => (
                <Swatch seed={x.id} title={x.title} />
              ))}
            </View>
          </Row>
          <Row title={tr('settings.variant')} body={tr('settings.variant_body')}>
            <Segmented
              value={scheme().split('/')[1] ?? 'tonal-spot'}
              onChange={(v) => saveSettings({ scheme: `${scheme().split('/')[0]}/${v}` })}
              items={VARIANTS}
            />
          </Row>
        </>
      );
    case 'general':
      return (
        <>
          <Row title={tr('settings.ui_lang')} body={tr('settings.ui_lang_body')}>
            <Picker
              items={[
                { value: '', title: tr('settings.ui_lang_device') },
                { value: 'en', title: 'English' },
                { value: 'zh-CN', title: '简体中文' },
              ]}
              value={uiLang() ?? ''}
              onChange={(v) => saveSettings({ ui: v || null })}
              label={tr('settings.ui_lang')}
              outlined
              testID="settings-ui-lang"
            />
          </Row>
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
          <Row title={tr('settings.after')} body={tr('settings.after_body')}>
            <Picker
              items={(Object.keys(AFTER) as AfterSaying[]).map((k) => ({ value: k, title: AFTER[k].title }))}
              value={afterSaying()}
              onChange={(v) => setAfterSaying(v as AfterSaying)}
              label={tr('settings.after')}
              outlined
              testID="settings-after"
            />
          </Row>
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
          <Row title={tr('settings.update')} body={tr('settings.update_body')}>
            <UpdateRow />
          </Row>
          <Row title={tr('changelog.title')} body={tr('changelog.row_body')}>
            <ChangelogRow />
          </Row>
        </>
      );
    case 'agent':
      return (
        <>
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
    case 'diagnostics':
      return <DiagnosticsPage />;
    case 'keys':
      return (
        <Row title={tr('settings.section.keys')} body={tr('settings.keys_body')}>
          <View class="gap-(--space-1)">
            {ACTIONS.map((a) => (
              <KeyRow a={a} editing={editingKey() === a.id} onEdit={(on) => editingKey.set(on ? a.id : null)} />
            ))}
          </View>
        </Row>
      );
    case 'rating':
      return (
        <Row title={tr('settings.section.rating')} body={tr('settings.rating_body')}>
          <View class="gap-(--space-2)">
            {dimensions().map((d) => (
              <View class="h-10 flex-row items-center gap-(--space-3)" testID={`dimension-${d.id}`}>
                <Text class="flex-1 text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{d.name}</Text>
                <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
                  {d.scored ? tr('settings.scored', { n: d.scored, mean: d.mean }) : tr('settings.unscored')}
                </Text>
                <IconButton
                  icon="x"
                  label={tr('settings.remove_dimension', { name: d.name })}
                  size="sm"
                  onPress={async () => {
                    await op('remove_dimension', { id: d.id });
                    await refresh();
                  }}
                />
              </View>
            ))}
            <TextField
              value={dimension()}
              onChange={dimension.set}
              onSubmit={async () => {
                const id = dimension().trim();
                if (!id) return;
                await op('set_dimension', { id, name: id });
                dimension.set('');
                await refresh();
              }}
              label={tr('settings.new_dimension')}
              placeholder={tr('settings.new_dimension_hint')}
              testID="settings-dimension"
            />
          </View>
        </Row>
      );
    case 'projects':
      return (
        <>
          <Row title={tr('settings.folders')} body={tr('settings.folders_body')}>
            <Folders />
          </Row>
          <Row title={tr('settings.server')} body={tr('settings.server_body', { server: DEFAULT_SERVER })}>
            <TextField
              value={address()}
              onChange={address.set}
              onSubmit={() => {
                server.set(address().trim() || DEFAULT_SERVER);
                void Storage.setItem('moga.server', server());
                void loadProject();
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
          <If when={!WEB}>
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
          </If>
          <Row title={tr('settings.section.panels')} body={tr('settings.panels_body')}>
            <View class="gap-(--space-2)">
              {panels().map((p) => (
                <View class="h-10 flex-row items-center gap-(--space-3)">
                  <Icon name={p.icon} size={18} tone="muted-foreground" />
                  <Text class="flex-1 text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{p.title}</Text>
                  <Chip label={p.source === 'plugin' ? tr('settings.plugin') : 'MOGA'} tone={p.source === 'plugin' ? 'primary' : 'neutral'} />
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
  const title = () => SECTIONS.find((x) => x.id === section())!.title;
  // Esc leaves, as the rail's 关闭 and the page's back arrow do
  effect(() => keymap.bind({ escape: () => settingsOpen.set(false) }, { when: 'always' }));
  // a page of its own over everything right of the rail: one solid surface (nothing of the panels shows through), its
  // sections down the left, the section's page on the right
  return (
    <View class="absolute inset-0 flex-row overflow-hidden rounded-(--radius-lg) bg-surface-container-low" testID="settings-screen">
      <View class="w-64 gap-(--space-1) p-(--space-3)" testID="settings-nav">
        <View class="flex-row items-center gap-(--space-1) pb-(--space-3) pt-(--space-1)">
          <IconButton icon="chevron-left" label={tr('settings.back')} onPress={() => settingsOpen.set(false)} testID="settings-close" />
          <Text class="text-(length:--type-title-large) leading-(--type-title-large-line) font-semibold text-foreground">{tr('settings.title')}</Text>
        </View>
        {SECTIONS.map((x) => (
          <Press
            ref={spot(`settings-nav-${x.id}`, () => () => section.set(x.id))}
            onPress={() => section.set(x.id)}
            selected={section() === x.id}
            accessibilityLabel={x.title}
            class="group h-14 flex-row items-center gap-(--space-4) rounded-(--radius-full) px-(--space-5) hover:bg-accent selected:bg-secondary-container"
            testID={`settings-nav-${x.id}`}
          >
            <Icon name={x.icon} size={20} tone={section() === x.id ? 'on-secondary-container' : 'muted-foreground'} />
            <Text class="text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-muted-foreground group-selected:text-on-secondary-container">
              {x.title}
            </Text>
          </Press>
        ))}
      </View>
      <View class="flex-1 overflow-hidden rounded-(--radius-lg) bg-surface-container-lowest my-(--space-3) mr-(--space-3)">
        <View class="h-(--panel-header) shrink-0 flex-row items-center px-(--space-6)">
          <Text class="flex-1 text-(length:--type-title-medium) leading-(--type-title-medium-line) font-semibold text-foreground">{title()}</Text>
        </View>
        <Scroll class="flex-1" contentClass="max-w-3xl gap-(--space-3) px-(--space-6) pb-(--space-6)" testID="settings">
          {section() ? <Page id={section()} /> : null}
        </Scroll>
      </View>
    </View>
  );
}
