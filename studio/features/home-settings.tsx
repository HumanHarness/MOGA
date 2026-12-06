// Settings from the start screen (features/launcher.tsx), before any project is open: the gear at its top right opens
// them over the page. A desktop or a browser shows the Studio's own Settings screen; a phone shows its list of
// sections, and a section's page in place of the list, each with a way back (and Android's back). What needs a
// project (its rating dimensions, its preview language, the guide that runs in it) is left out until one is open.
import { cleanup, signal, View } from 'nsh';
import { BackHandler } from 'nsh/mobile';
import { bind } from '../scope';
import { phone } from './phone-mode';
import { PhoneSettings, PhoneSettingsPage } from './phone-settings';
import { SettingsScreen, type Section } from './settings';
import { settingsOpen } from './settings-open';

export function HomeSettings() {
  // the section a phone shows, over its list
  const at = signal<Section | null>(null);
  const close = () => {
    at.set(null);
    settingsOpen.set(false);
  };
  // Settings left open in a project do not cover the start screen as it comes, nor the project as it opens
  settingsOpen.set(false);
  cleanup(() => settingsOpen.set(false));
  // Android's back: the page to the list, the list to the start screen (a phone only: nsh/mobile is not on the web)
  if (phone())
    cleanup(
      BackHandler.on(
        'press',
        bind(() => {
          if (!settingsOpen()) return false;
          if (at()) at.set(null);
          else close();
          return true;
        }),
      ),
    );
  return (
    <If when={settingsOpen()}>
      <View class="absolute inset-0 bg-surface-container-low" testID="home-settings">
        <If when={phone()} else={<SettingsScreen />}>
          <If when={at()} else={<PhoneSettings onOpen={at.set} onBack={close} />}>
            <PhoneSettingsPage id={at()!} onBack={() => at.set(null)} />
          </If>
        </If>
      </View>
    </If>
  );
}
