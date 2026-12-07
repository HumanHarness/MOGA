// Settings from the start screen (features/launcher.tsx), before any project is open: the gear at its top right opens
// them over the page. A desktop or a browser shows the Studio's own Settings screen; a phone shows its list of
// sections, and a section's page in place of the list, each with a way back (and Android's back). What needs a
// project (its rating dimensions, its preview language, the guide that runs in it) is left out until one is open.
import { cleanup, View } from 'nsh';
import { bind, scoped } from '../scope';
import { onBack, phone } from './phone-mode';
import { PhoneSettings, PhoneSettingsPage } from './phone-settings';
import { section, SettingsScreen, type Section } from './settings';
import { settingsOpen } from './settings-open';

// The section a phone opens directly on from the start screen (e.g. Account from the Home avatar),
// and whether going back returns straight to the start screen instead of the Settings section list.
const phoneTarget = scoped<Section | null>(null);
const phoneDirect = scoped(false);

/** Opens Settings from the start screen: directly on a section (desktop and phone alike), or the default view. */
export function openHomeSettings(target?: Section) {
  if (target) {
    section.set(target);
    phoneTarget.set(target);
    phoneDirect.set(true);
  } else {
    phoneTarget.set(null);
    phoneDirect.set(false);
  }
  settingsOpen.set(true);
}

export function HomeSettings() {
  const close = () => {
    phoneTarget.set(null);
    phoneDirect.set(false);
    settingsOpen.set(false);
  };
  const backFromPage = () => {
    if (phoneDirect()) close();
    else phoneTarget.set(null);
  };
  // Settings left open in a project do not cover the start screen as it comes, nor the project as it opens
  settingsOpen.set(false);
  phoneTarget.set(null);
  phoneDirect.set(false);
  cleanup(() => {
    settingsOpen.set(false);
    phoneTarget.set(null);
    phoneDirect.set(false);
  });
  // Android's back: a direct section returns to the start screen; a section opened from the list returns to the list
  onBack(
    bind(() => {
      if (!settingsOpen()) return false;
      if (phoneTarget()) backFromPage();
      else close();
      return true;
    }),
  );
  return (
    <If when={settingsOpen()}>
      <View class="absolute inset-0 bg-surface-container-low" testID="home-settings">
        <If when={phone()} else={<SettingsScreen />}>
          <If
            when={phoneTarget()}
            else={
              <PhoneSettings
                onOpen={(id) => {
                  phoneDirect.set(false);
                  phoneTarget.set(id);
                }}
                onBack={close}
              />
            }
          >
            <PhoneSettingsPage id={phoneTarget()!} onBack={backFromPage} />
          </If>
        </If>
      </View>
    </If>
  );
}
