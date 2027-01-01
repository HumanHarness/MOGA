// The choices a person makes once and may change in Settings: the language the Studio speaks, light, dark or the
// system's appearance, the colour the Studio is tinted with, and which layout to start from. The start screen and the
// invite-code screen offer the language; the rest is asked when the first project opens (LayoutDialog); Settings shows
// the same controls.
import { Image, signal, Storage, Text, View, type ImageAsset, type JSX } from 'nsh';
import { Button as Press, Dialog } from 'nsh/base';
import { Button } from '../ui/button';
import { dialogBox } from '../ui/dialog';
import { Segmented } from '../ui/tabs';
import { Picker } from '../ui/select';
import { appearance, mode, saveSettings, scheme, setMode, uiLangTag, UI_LANGUAGES, type Appearance } from '../store';
import themes from '../themes.json';
import { PRESETS, applyPreset, preset, type Preset } from '../panels';
import { t as tr } from 'nsh/i18n';
import { choosePreset, presetNow } from '../key-store';
import { LogoMark } from '../ui/logo';
import jianyingIcon from '../presets/editors/jianying.webp';
import premiereIcon from '../presets/editors/premiere.svg';
import resolveIcon from '../presets/editors/resolve.webp';
import finalcutIcon from '../presets/editors/finalcut.webp';
import aftereffectsIcon from '../presets/editors/aftereffects.svg';
import { track } from './consent';
import { reviewing } from './incoming';

export const APPEARANCES: { value: Appearance; label: string }[] = [
  {
    value: 'system',
    get label() {
      return tr('settings.system');
    },
  },
  {
    value: 'light',
    get label() {
      return tr('settings.light');
    },
  },
  {
    value: 'dark',
    get label() {
      return tr('settings.dark');
    },
  },
];

/** The language the Studio speaks. Until one is picked it is the device's, shown by its name (简体中文), not as
 * "follow device"; picking one keeps it. */
export function LanguagePick(props: { testID: string }) {
  return (
    <Picker
      items={[...UI_LANGUAGES]}
      value={uiLangTag()}
      onChange={(v) => saveSettings({ ui: v })}
      label={tr('settings.ui_lang')}
      outlined
      testID={props.testID}
    />
  );
}

export function AppearancePick() {
  return <Segmented value={appearance()} onChange={(m) => setMode(m)} items={APPEARANCES} />;
}

const SEEDS: { id: string; title: string }[] = (['classic-blue', 'mist-purple', 'forest-green', 'warm-amber'] as const).map((id) => ({
  id,
  get title() {
    return tr(`settings.seed.${id}`);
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

/** The Studio drawn small in one appearance, in the colours of the scheme picked, as the layout pictures draw it: the
 * conversation with a few lines of text, the preview over the timeline. Panels are plain blocks with small corners;
 * the dark one stays a soft grey, as the panels read in the dark Studio. */
function Mini(props: { m: 'light' | 'dark'; half?: 'right' }) {
  const c = () => SCHEMES[scheme()]?.[props.m] ?? SCHEMES['classic-blue/tonal-spot']![props.m];
  const dark = props.m === 'dark';
  const ground = () => c()[dark ? 'surface-container-highest' : 'surface-container-high'];
  const panel = () => c()[dark ? 'secondary-container' : 'surface-container-lowest'];
  const ink = (w: string, k = 'muted-foreground', o = 0.3) => <View class={`h-1 ${w} rounded-(--radius-xs)`} style={{ backgroundColor: c()[k], opacity: o }} />;
  return (
    <View class="flex-1 flex-row gap-(--space-1) p-(--space-1)" style={{ backgroundColor: ground() }}>
      {props.half === 'right' ? null : (
        <View class="w-1/3 gap-(--space-1) rounded-(--radius-xs) p-(--space-1)" style={{ backgroundColor: panel() }}>
          {ink('w-full')}
          {ink('w-2/3')}
          <View class="items-end">
            <View
              class="w-3/4 gap-(--space-1) rounded-(--radius-xs) p-(--space-1)"
              style={{ backgroundColor: c()[dark ? 'surface-container-highest' : 'secondary-container'] }}
            >
              {ink('w-full', 'on-secondary-container', 0.35)}
            </View>
          </View>
          {ink('w-3/4')}
          {ink('w-1/2')}
        </View>
      )}
      <View class="flex-1 gap-(--space-1)">
        <View class="flex-1 items-center justify-center rounded-(--radius-xs)" style={{ backgroundColor: panel() }}>
          <View class="h-1/2 w-1/2 rounded-(--radius-xs)" style={{ backgroundColor: c()['surface-container-highest'] }}>
            <View class="m-(--space-1) h-1 w-1/3 rounded-(--radius-xs)" style={{ backgroundColor: c().primary, opacity: 0.55 }} />
          </View>
        </View>
        <View class="h-4 flex-row items-center gap-(--space-1) rounded-(--radius-xs) p-(--space-1)" style={{ backgroundColor: panel() }}>
          <View class="h-1 w-1/3 rounded-(--radius-xs)" style={{ backgroundColor: c().primary, opacity: 0.45 }} />
          {ink('flex-1')}
        </View>
      </View>
    </View>
  );
}

/** Light, dark or the system's, as cards that show each (the system's half one, half the other), like the colours. */
export function AppearanceCards() {
  return (
    <View class="flex-row gap-(--space-2)">
      {APPEARANCES.map((a) => (
        <Press
          onPress={() => setMode(a.value)}
          selected={appearance() === a.value}
          accessibilityLabel={a.label}
          class="group flex-1 items-center gap-(--space-2) rounded-(--radius-lg) p-(--space-2) hover:bg-accent selected:bg-secondary-container"
          testID={`appearance-${a.value}`}
        >
          <View class="h-20 w-full flex-row overflow-hidden rounded-(--radius-sm)">
            {a.value === 'system' ? (
              <>
                <Mini m="light" />
                <Mini m="dark" half="right" />
              </>
            ) : (
              <Mini m={a.value} />
            )}
          </View>
          <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-foreground group-selected:text-on-secondary-container">
            {a.label}
          </Text>
        </Press>
      ))}
    </View>
  );
}

export function SeedPick() {
  return (
    <View class="flex-row flex-wrap gap-(--space-2)">
      {SEEDS.map((x) => (
        <Swatch seed={x.id} title={x.title} />
      ))}
    </View>
  );
}

/** A panel drawn small: its place in the window, with `children` as a sketch of what it holds. */
function Pane(props: { grow: number; children: JSX.Element }) {
  return (
    <View class="min-h-0 min-w-0 gap-(--space-1) rounded-(--radius-xs) bg-surface-container-low p-(--space-1)" style={{ flexGrow: props.grow, flexBasis: 0 }}>
      {props.children}
    </View>
  );
}
const Bar = (props: { w: `${number}%`; tone?: string; h?: number }) => (
  <View class={`rounded-(--radius-full) ${props.tone ?? 'bg-outline/55'}`} style={{ width: props.w, height: props.h ?? 3 }} />
);
/** Each layout drawn as a sketch of its window in the theme's own colours, so it reads the same in light and dark and
 * with any seed colour: the rail, the conversation, the preview, and in 对话 + 预览 + 时间线 the tracks under it. */
function Shot(props: { id: Preset }) {
  return (
    <View
      class="w-full flex-row gap-(--space-1) overflow-hidden rounded-(--radius-sm) bg-surface-container-highest p-(--space-2)"
      style={{ aspectRatio: 1.6 }}
      testID={`preset-shot-${props.id}`}
    >
      <View class="w-4 items-center gap-(--space-1) pt-(--space-1)">
        <View class="h-1.5 w-1.5 rounded-(--radius-full) bg-primary" />
        <View class="h-1 w-1 rounded-(--radius-full) bg-primary/60" />
        <View class="h-1 w-1 rounded-(--radius-full) bg-outline/60" />
        <View class="h-1 w-1 rounded-(--radius-full) bg-outline/60" />
      </View>
      <Pane grow={2}>
        <Bar w="40%" tone="bg-outline/40" />
        <View class="mt-(--space-1) items-end">
          <View class="h-2.5 rounded-(--radius-xs) bg-primary/60" style={{ width: '70%' }} />
        </View>
        <Bar w="85%" />
        <Bar w="70%" />
        <Bar w="55%" />
        <View class="flex-1" />
        <View class="h-3 w-full rounded-(--radius-xs) bg-surface-container-high" />
      </Pane>
      <View class="min-w-0 gap-(--space-1)" style={{ flexGrow: 3, flexBasis: 0 }}>
        <Pane grow={3}>
          <Bar w="25%" tone="bg-outline/40" />
          <View class="flex-1 items-center justify-center gap-(--space-1) rounded-(--radius-xs) bg-primary">
            <Bar w="40%" tone="bg-primary-foreground" h={5} />
            <Bar w="25%" tone="bg-primary-foreground/70" />
          </View>
          <Bar w="100%" tone="bg-outline/40" />
        </Pane>
        {props.id === 'pro' ? (
          <Pane grow={2}>
            <Bar w="100%" tone="bg-outline/40" h={2} />
            <View class="flex-1 justify-around">
              <View class="flex-row gap-(--space-1)" style={{ paddingLeft: '30%' }}>
                <View class="h-1.5 rounded-(--radius-xs) bg-good-strong" style={{ width: '35%' }} />
              </View>
              <View class="flex-row gap-(--space-1)" style={{ paddingLeft: '8%' }}>
                <View class="h-1.5 rounded-(--radius-xs) bg-tertiary" style={{ width: '30%' }} />
              </View>
              <View class="flex-row gap-(--space-1)">
                <View class="h-1.5 rounded-(--radius-xs) bg-primary" style={{ width: '50%' }} />
                <View class="h-1.5 rounded-(--radius-xs) bg-primary" style={{ width: '45%' }} />
              </View>
              <View class="absolute top-0 bottom-0 w-0.5 bg-foreground" style={{ left: '38%' }} />
            </View>
          </Pane>
        ) : null}
      </View>
    </View>
  );
}

export function PresetPick() {
  return (
    <View class="flex-row gap-(--space-2)">
      {PRESETS.map((p) => (
        <Press
          onPress={() => applyPreset(p.id)}
          selected={preset() === p.id}
          class="group flex-1 items-center gap-(--space-2) rounded-(--radius-lg) p-(--space-2) hover:bg-surface-container-highest selected:bg-secondary-container"
          accessibilityLabel={`${p.title}：${p.body}`}
          testID={`preset-${p.id}`}
        >
          <Shot id={p.id} />
          <View class="items-center gap-(--space-1)">
            <Text class="text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-foreground group-selected:text-on-secondary-container">
              {p.title}
            </Text>
            <Text class="text-center text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground group-selected:text-on-secondary-container">
              {p.body}
            </Text>
          </View>
        </Press>
      ))}
    </View>
  );
}

/** The editor a person comes from, for the keys (docs/decisions/timeline.md#key-scopes): 剪映's on track compositions
 * (the default), DaVinci Resolve's or Final Cut Pro's there, Premiere Pro's there with After Effects' on layer compositions, After Effects'
 * on layer compositions only, or MOGA's own. Changed later in Settings › 快捷键. */
const EDITORS = {
  jianying: { tracks: 'jianying', layers: 'moga' },
  moga: { tracks: 'moga', layers: 'moga' },
  premiere: { tracks: 'premiere', layers: 'aftereffects' },
  resolve: { tracks: 'resolve', layers: 'moga' },
  finalcut: { tracks: 'finalcut', layers: 'moga' },
  aftereffects: { tracks: 'moga', layers: 'aftereffects' },
} as const;
type Editor = keyof typeof EDITORS;
/** The editor whose keys are used now (剪映's until one is chosen); MOGA's when the two scopes match none. */
const editorNow = (): Editor =>
  (Object.keys(EDITORS) as Editor[]).find((e) => EDITORS[e].tracks === presetNow('tracks') && EDITORS[e].layers === presetNow('layers')) ?? 'moga';
/** Each editor as the picker shows it: its own app icon (presets/editors/, from its maker's store listing or, for
 * Adobe's, the CC0 SVG Logos set), and its name. MOGA's is its own mark. */
const EDITOR_ITEMS: { value: Editor; label: () => string; icon?: ImageAsset }[] = [
  { value: 'jianying', label: () => tr('preset.editor_jianying'), icon: jianyingIcon },
  { value: 'premiere', label: () => 'Premiere Pro', icon: premiereIcon },
  { value: 'resolve', label: () => 'DaVinci Resolve', icon: resolveIcon },
  { value: 'finalcut', label: () => 'Final Cut Pro', icon: finalcutIcon },
  { value: 'aftereffects', label: () => 'After Effects', icon: aftereffectsIcon },
  { value: 'moga', label: () => 'MOGA' },
];
/** The editors as icon-and-name choices, the one in use marked in the primary colour: 剪映 until one is picked. */
export function EditorPick() {
  const pick = (e: Editor) => {
    choosePreset('tracks', EDITORS[e].tracks);
    choosePreset('layers', EDITORS[e].layers);
  };
  return (
    <View class="flex-row flex-wrap gap-(--space-2)" testID="setup-editor-bar">
      {EDITOR_ITEMS.map((e) => (
        <Press
          onPress={() => pick(e.value)}
          selected={editorNow() === e.value}
          accessibilityLabel={e.label()}
          class={`group h-10 flex-row items-center gap-(--space-2) rounded-(--radius-full) pl-(--space-2) pr-(--space-4) ${editorNow() === e.value ? 'bg-primary' : 'bg-surface-container-high hover:bg-surface-container-highest'}`}
          testID={`setup-editor-${e.value}`}
        >
          {e.icon ? (
            <Image src={e.icon} style={{ width: 24, height: 24 }} />
          ) : (
            <View class="h-6 w-6 items-center justify-center">
              <LogoMark size={20} playing={() => false} tone={editorNow() === 'moga' ? 'primary-foreground' : 'primary'} />
            </View>
          )}
          <Text class="text-(length:--type-label-large) leading-(--type-label-large-line) text-foreground group-selected:font-medium group-selected:text-primary-foreground">
            {e.label()}
          </Text>
        </Press>
      ))}
    </View>
  );
}

/** How the window looks and which panels it starts with are asked the first time a project opens, not before: by then
 * the person knows what they came to make. Two steps in one dialog: the look (light or dark, the colour), then the
 * layout. `moga.setup` is `done` once answered (a Studio that asked on the start screen wrote it there, and is not asked
 * again). */
const setupOpen = signal(false);
const step = signal<'look' | 'layout'>('look');
let answered: (() => void) | null = null;
/** Asks for the look and the layout when they were never picked; resolves once they are (or right away). */
export async function askLayout() {
  // a page for looking has its own layout: asked when the Studio itself is first opened
  if (reviewing) return;
  if ((await Storage.getItem('moga.setup').catch(() => 'done')) === 'done') return;
  step.set('look');
  setupOpen.set(true);
  await new Promise<void>((r) => (answered = r));
}
function doneSetup() {
  setupOpen.set(false);
  void Storage.setItem('moga.setup', 'done');
  answered?.();
  answered = null;
}
const LABEL = 'text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-foreground';
/** Each choice of the first step on a ground of its own, so the three read apart. */
const CARD = 'rounded-(--radius-lg) bg-surface-container p-(--space-4)';

export function LayoutDialog() {
  const look = () => step() === 'look';
  return (
    <Dialog
      open={setupOpen()}
      // closed without a pick: the look and the layout it opened with stay, and are not asked again
      onOpenChange={({ open }) => !open && doneSetup()}
      accessibilityLabel={look() ? tr('preset.look_title') : tr('preset.ask_title')}
      style={dialogBox(720)}
      class="m-auto gap-(--space-4) rounded-(--radius-xl) bg-surface-container-high p-(--space-6) shadow-lg"
      backdropClass="absolute inset-0 bg-scrim/40"
      testID="layout-dialog"
    >
      <View class="gap-(--space-1)">
        <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground">{look() ? '1 / 2' : '2 / 2'}</Text>
        <Text class="text-(length:--type-title-large) leading-(--type-title-large-line) text-foreground">
          {look() ? tr('preset.look_title') : tr('preset.ask_title')}
        </Text>
        <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">
          {look() ? tr('preset.look_body') : tr('preset.ask_body')}
        </Text>
      </View>
      <If when={look()}>
        <View class="gap-(--space-3)" testID="setup-look">
          <View class={`flex-row items-center gap-(--space-3) ${CARD}`}>
            <Text class={`flex-1 ${LABEL}`}>{tr('settings.ui_lang')}</Text>
            <LanguagePick testID="setup-lang" />
          </View>
          <View class={`gap-(--space-3) ${CARD}`}>
            <Text class={LABEL}>{tr('settings.mode')}</Text>
            <AppearanceCards />
          </View>
          <View class={`gap-(--space-3) ${CARD}`}>
            <Text class={LABEL}>{tr('settings.seed')}</Text>
            <SeedPick />
          </View>
          <View class="flex-row justify-end pt-(--space-3)">
            <Button label={tr('preset.next')} icon="chevron-right" onPress={() => step.set('layout')} testID="setup-next" />
          </View>
        </View>
      </If>
      <If when={!look()}>
        <View class="gap-(--space-4)">
          <PresetPick />
          <View class={`gap-(--space-3) ${CARD}`}>
            <Text class={LABEL}>{tr('preset.editor')}</Text>
            <EditorPick />
          </View>
          <View class="flex-row justify-between pt-(--space-3)">
            <Button label={tr('preset.back')} icon="chevron-left" variant="text" onPress={() => step.set('look')} testID="setup-back" />
            <Button
              label={tr('preset.ask_go')}
              icon="check"
              onPress={() => (applyPreset(preset()), track('editor_chosen', { editor: editorNow() }), doneSetup())}
              testID="layout-go"
            />
          </View>
        </View>
      </If>
    </Dialog>
  );
}
