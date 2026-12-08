// The open project's settings (project_settings): the control bar's 工程 menu opens them as a dialog, where its name
// and about are changed. The library no longer names the project: the window and the start screen do, and this is
// where it is set.
import { Scroll, signal, Text, View } from 'nsh';
import { Dialog } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { op, WEB } from '../api';
import { Button } from '../ui/button';
import { dialogBox } from '../ui/dialog';
import { TextField } from '../ui/field';
import { info } from '../store';
import { here, scoped } from '../scope';
import { Labeled } from './account';

type Settings = { name: string; about: string; lang: string; dir: string };

const open = scoped(false);
const name = scoped('');
const about = scoped('');
const dir = scoped('');
const busy = signal(false);
const error = scoped('');

/** Opens the dialog on what the project's moga.json says now. */
export async function openProjectSettings() {
  const w = here();
  error.set('');
  name.set(info()?.name ?? '');
  about.set(info()?.about ?? '');
  open.set(true);
  try {
    const s = await op<Settings>('project_settings', {}, w);
    w.run(() => {
      name.set(s.name);
      about.set(s.about);
      dir.set(s.dir);
    });
  } catch (e) {
    w.run(() => error.set((e as Error).message));
  }
}

async function save() {
  const w = here();
  busy.set(true);
  error.set('');
  try {
    const s = await op<Settings>('project_settings', { name: name().trim(), about: about().trim() }, w);
    // the window's title, the start screen and the publish dialog read the project's info
    w.run(() => {
      const i = info();
      if (i) info.set({ ...i, name: s.name, about: s.about || undefined });
      open.set(false);
    });
  } catch (e) {
    w.run(() => error.set((e as Error).message));
  } finally {
    busy.set(false);
  }
}

export function ProjectSettingsDialog() {
  return (
    <Dialog
      open={open()}
      onOpenChange={({ open: o }) => !o && open.set(false)}
      accessibilityLabel={tr('projects.settings_title')}
      style={dialogBox(480)}
      class="m-auto gap-(--space-4) rounded-(--radius-xl) bg-surface-container-high p-(--space-6) shadow-lg"
      backdropClass="absolute inset-0 bg-scrim/40"
      testID="project-settings"
    >
      <Text class="text-(length:--type-title-large) leading-(--type-title-large-line) text-foreground">{tr('projects.settings_title')}</Text>
      <Scroll class="shrink" contentClass="gap-(--space-4)">
        <Labeled label={tr('projects.settings_name')}>
          <TextField value={name()} onChange={name.set} onSubmit={() => void save()} label={tr('projects.settings_name')} testID="project-settings-name" />
        </Labeled>
        <Labeled label={tr('projects.settings_about')}>
          <View class="gap-(--space-1)">
            <TextField
              value={about()}
              onChange={about.set}
              label={tr('projects.settings_about')}
              placeholder={tr('projects.settings_about_hint')}
              multiline
              testID="project-settings-about"
            />
            <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('projects.settings_about_note')}</Text>
          </View>
        </Labeled>
        {/* a tab keeps its project in the browser's storage: there is no folder to show */}
        {!WEB && dir() ? (
          <Labeled label={tr('projects.settings_folder')}>
            <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-foreground" testID="project-settings-folder">
              {dir()}
            </Text>
          </Labeled>
        ) : null}
      </Scroll>
      {error() ? <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive">{error()}</Text> : null}
      <View class="flex-row justify-end gap-(--space-2)">
        <Button label={tr('common.cancel')} variant="text" onPress={() => open.set(false)} />
        <Button
          label={tr('projects.settings_save')}
          icon="check"
          disabled={busy() || !name().trim()}
          onPress={() => void save()}
          testID="project-settings-save"
        />
      </View>
    </Dialog>
  );
}
