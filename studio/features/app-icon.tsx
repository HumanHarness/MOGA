// The app's icon in the Dock and the taskbar, picked in Settings and kept on this device. By default it follows the
// theme colour and the appearance (light or dark); vivid follows the theme colour only; the rest are fixed looks.
// The pictures are drawn by scripts/app-icons.ts; the Studio's own Rust (ext/moga-native, linked on macOS, Windows and Linux)
// puts one on the Dock or the windows while MOGA runs. Elsewhere the setting is not offered.
import { cleanup, effect, Image, platform, signal, Storage, Text, View, type ImageAsset } from 'nsh';
import { Tray, Window, windows } from 'nsh/desktop';
import { here } from '../scope';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { mode, scheme } from '../store';
import classicBlue from '../art/icons/classic-blue.png';
import classicBlueDark from '../art/icons/classic-blue-dark.png';
import classicBlueVivid from '../art/icons/classic-blue-vivid.png';
import mistPurple from '../art/icons/mist-purple.png';
import mistPurpleDark from '../art/icons/mist-purple-dark.png';
import mistPurpleVivid from '../art/icons/mist-purple-vivid.png';
import forestGreen from '../art/icons/forest-green.png';
import forestGreenDark from '../art/icons/forest-green-dark.png';
import forestGreenVivid from '../art/icons/forest-green-vivid.png';
import warmAmber from '../art/icons/warm-amber.png';
import warmAmberDark from '../art/icons/warm-amber-dark.png';
import warmAmberVivid from '../art/icons/warm-amber-vivid.png';
import graphite from '../art/icons/graphite.png';
import onyx from '../art/icons/onyx.png';
import porcelain from '../art/icons/porcelain.png';
import chrome from '../art/icons/chrome.png';
import paper from '../art/icons/paper.png';
import glass from '../art/icons/glass.png';

const PICTURES: Record<string, ImageAsset> = {
  'classic-blue': classicBlue,
  'classic-blue-dark': classicBlueDark,
  'classic-blue-vivid': classicBlueVivid,
  'mist-purple': mistPurple,
  'mist-purple-dark': mistPurpleDark,
  'mist-purple-vivid': mistPurpleVivid,
  'forest-green': forestGreen,
  'forest-green-dark': forestGreenDark,
  'forest-green-vivid': forestGreenVivid,
  'warm-amber': warmAmber,
  'warm-amber-dark': warmAmberDark,
  'warm-amber-vivid': warmAmberVivid,
  graphite,
  onyx,
  porcelain,
  chrome,
  paper,
  glass,
};

/** What a person picks: the theme's icon, its vivid one, or a fixed look. */
export const APP_ICONS = ['theme', 'vivid', 'graphite', 'onyx', 'porcelain', 'chrome', 'paper', 'glass'] as const;
export type AppIconChoice = (typeof APP_ICONS)[number];
/** The theme colour the app was packaged in (studio/art/app-icon.png is its light icon). */
const PACKAGED = 'classic-blue';

export const appIcon = signal<AppIconChoice>('theme');
/** Whether this app can change its icon: its Rust is linked here (macOS and Windows) and took the first one. */
export const appIconSupported = signal(false);

/** The picture a choice shows now, with the theme colour and the appearance as they are. */
export function iconFor(choice: AppIconChoice): string {
  const seed = scheme().split('/')[0] ?? PACKAGED;
  if (choice === 'theme') return mode() === 'dark' ? `${seed}-dark` : seed;
  if (choice === 'vivid') return `${seed}-vivid`;
  return choice;
}

export function setAppIcon(choice: AppIconChoice) {
  appIcon.set(choice);
  void Storage.setItem('moga.app-icon', choice);
}

/** One icon for the application, shared by every project window. */
export function installAppIcon() {
  const native = signal<typeof import('moga-native') | null | undefined>(undefined);
  void Promise.all([import('moga-native').catch(() => null), Storage.getItem('moga.app-icon').catch(() => null)]).then(([api, kept]) => {
    if (kept && (APP_ICONS as readonly string[]).includes(kept)) appIcon.set(kept as AppIconChoice);
    native.set(api);
  });
  const focus = () => Window.get(here().win)?.focus();
  let shown: string | undefined;
  let projectWindows: string | undefined;
  effect(() => {
    const api = native();
    if (api === undefined) return;
    const id = iconFor(appIcon());
    const projects =
      platform.os === 'windows'
        ? windows()
            .filter((w) => !w.parent)
            .map((w) => w.id)
            .join('\n')
        : '';
    if (id === shown && projects === projectWindows) return;
    projectWindows = projects;
    if (platform.os === 'windows' && id !== shown) {
      Tray.set({ icon: PICTURES[id], tooltip: 'MOGA', onClick: focus, menu: [{ label: 'MOGA', onSelect: focus }, { role: 'quit' }] });
    }
    shown = id;
    void api?.AppIcon.set(id).then((ok) => {
      if (ok) appIconSupported.set(true);
    });
  });
  if (platform.os === 'windows') cleanup(() => Tray.set(null));
}

const label = (choice: AppIconChoice) => tr(`settings.app_icon.${choice}`);

/** The icons to pick from, each drawn as it would show now. */
export function AppIconPick() {
  return (
    <View class="flex-row flex-wrap gap-(--space-2)">
      {APP_ICONS.map((choice) => (
        <Press
          onPress={() => setAppIcon(choice)}
          selected={appIcon() === choice}
          accessibilityLabel={tr('settings.app_icon_label', { name: label(choice) })}
          class={`items-center gap-(--space-1) rounded-(--radius-lg) p-(--space-2) hover:bg-accent ${appIcon() === choice ? 'bg-secondary-container' : ''}`}
          testID={`app-icon-${choice}`}
        >
          <Image src={PICTURES[iconFor(choice)]!} style={{ width: TILE, height: TILE }} />
          <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-foreground">{label(choice)}</Text>
        </Press>
      ))}
    </View>
  );
}
const TILE = 56;
