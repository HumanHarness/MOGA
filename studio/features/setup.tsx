// The choices a person makes once and may change in Settings: the language the Studio speaks, light, dark or the
// system's appearance, the colour the Studio is tinted with, and which layout to start from. The start screen asks them first; Settings shows the same controls.
import { signal, Storage, Text, View } from 'nsh';
import { Button as Press, Dialog } from 'nsh/base';
import { Button } from '../ui/button';
import { dialogBox } from '../ui/dialog';
import { Segmented } from '../ui/tabs';
import { Picker } from '../ui/select';
import { appearance, mode, saveSettings, scheme, setMode, uiLang, UI_LANGUAGES, type Appearance } from '../store';
import themes from '../themes.json';
import { PRESETS, applyPreset, preset, type Preset } from '../panels';
import { t as tr } from 'nsh/i18n';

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

/** The language the Studio speaks: the device's, or one picked. */
export function LanguagePick(props: { testID: string }) {
  return (
    <Picker
      items={[{ value: '', title: tr('settings.ui_lang_device') }, ...UI_LANGUAGES]}
      value={uiLang() ?? ''}
      onChange={(v) => saveSettings({ ui: v || null })}
      label={tr('settings.ui_lang')}
      outlined
      testID={props.testID}
    />
  );
}

export function AppearancePick() {
  return <Segmented value={appearance()} onChange={(m) => setMode(m)} items={APPEARANCES} />;
}

const SEEDS: { id: string; title: string }[] = ['classic-blue', 'mist-purple', 'forest-green', 'warm-amber'].map((id) => ({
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

export function SeedPick() {
  return (
    <View class="flex-row flex-wrap gap-(--space-2)">
      {SEEDS.map((x) => (
        <Swatch seed={x.id} title={x.title} />
      ))}
    </View>
  );
}

/** A preset drawn small: its panels as blocks in their places (chat on the left, the preview, the timeline under it;
 * for chat only, the history with its small before/after where the preview would be). */
function Sketch(props: { id: Preset }) {
  const side = 'w-5 rounded-(--radius-xs) bg-muted-foreground/25';
  return (
    <View class="h-14 w-24 flex-row gap-(--space-1) rounded-(--radius-sm) bg-surface-container-highest p-(--space-1)">
      <View class={side} />
      {/* chat only: the history at the right, its before/after frames inside it, no preview */}
      {props.id === 'chat' ? (
        <View class="flex-1 gap-(--space-1) rounded-(--radius-xs) bg-muted-foreground/25 p-(--space-1)">
          <View class="h-5 rounded-(--radius-xs) bg-primary/45" />
        </View>
      ) : (
        <View class="flex-1 gap-(--space-1)">
          <View class="flex-1 rounded-(--radius-xs) bg-primary/45" />
          {props.id === 'simple' ? null : <View class="h-3 rounded-(--radius-xs) bg-muted-foreground/25" />}
        </View>
      )}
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
          <Sketch id={p.id} />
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

/** The layout is asked the first time a project opens, not on the start screen: by then the person knows what they
 * came to make. `moga.setup` is `look` from the start screen's confirm until the layout is picked, then `done` (an
 * older Studio wrote `done` at once, and is not asked). */
const layoutOpen = signal(false);
let answered: (() => void) | null = null;
/** Asks for the layout when it was never picked; resolves once it is (or right away). */
export async function askLayout() {
  if ((await Storage.getItem('moga.setup').catch(() => 'done')) !== 'look') return;
  layoutOpen.set(true);
  await new Promise<void>((r) => (answered = r));
}
function doneLayout() {
  layoutOpen.set(false);
  void Storage.setItem('moga.setup', 'done');
  answered?.();
  answered = null;
}

export function LayoutDialog() {
  return (
    <Dialog
      open={layoutOpen()}
      // closed without a pick: the layout it opened with stays, and is not asked again
      onOpenChange={({ open }) => !open && doneLayout()}
      accessibilityLabel={tr('preset.ask_title')}
      style={dialogBox(720)}
      class="m-auto gap-(--space-4) rounded-(--radius-xl) bg-surface-container-high p-(--space-6) shadow-lg"
      backdropClass="absolute inset-0 bg-scrim/40"
      testID="layout-dialog"
    >
      <View class="gap-(--space-1)">
        <Text class="text-(length:--type-title-large) leading-(--type-title-large-line) text-foreground">{tr('preset.ask_title')}</Text>
        <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">{tr('preset.ask_body')}</Text>
      </View>
      <PresetPick />
      <View class="flex-row justify-end">
        <Button label={tr('preset.ask_go')} icon="check" onPress={() => (applyPreset(preset()), doneLayout())} testID="layout-go" />
      </View>
    </Dialog>
  );
}
