// The open project's settings (project_settings): the control bar's 工程 menu opens them as a dialog, where its name
// and about are changed, and its colour management chosen (project-colour.tsx, saved as soon as it is chosen), and the web domains its HTML layers may read from (page-domains.tsx, the same). The library no longer names the project: the window and the start screen do, and this is
// where it is set.
import { Scroll, Text, View } from 'nsh';
import { Dialog } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { rpc, stillInProject, WEB } from '../api';
import { Button } from '../ui/button';
import { dialogBox } from '../ui/dialog';
import { TextField } from '../ui/field';
import { info } from '../store';
import { here, scoped } from '../scope';
import { Labeled } from './account';
import { openPageDomains, PageDomainsSection } from './page-domains';
import { settingsOpenedBy } from './stage-page';
import { ProjectColourSection, readProjectColour } from './project-colour';

type Draft = { current: () => boolean; edited: Set<'name' | 'about'> };
const dialog = scoped<Draft | null>(null);
const name = scoped('');
const about = scoped('');
const dir = scoped('');
const phase = scoped<'reading' | 'ready' | 'saving'>('ready');
const error = scoped('');

/** Shown while its window still holds the project it was opened on: switching projects there dismisses it. */
const shown = () => {
  const d = dialog();
  return !!d && d.current();
};

/** Opens the dialog on what the project's moga.json says now. */
export async function openProjectSettings() {
  const w = here();
  const d: Draft = { current: stillInProject(w), edited: new Set() };
  const active = () => d.current() && dialog.of(w)() === d;
  error.set('');
  dir.set('');
  name.set(info()?.name ?? '');
  about.set(info()?.about ?? '');
  phase.set('reading');
  dialog.set(d);
  readProjectColour();
  openPageDomains();
  try {
    const s = await rpc('project_settings', {}, w);
    if (active()) {
      w.run(() => {
        if (!d.edited.has('name')) name.set(s.name);
        if (!d.edited.has('about')) about.set(s.about);
        dir.set(s.dir);
      });
    }
  } catch (e) {
    if (active()) error.of(w).set((e as Error).message);
  } finally {
    if (active()) phase.of(w).set('ready');
  }
}

settingsOpenedBy(() => void openProjectSettings());

function edit(field: 'name' | 'about', value: string) {
  dialog()?.edited.add(field);
  (field === 'name' ? name : about).set(value);
}

async function save() {
  const w = here();
  const d = dialog();
  if (!d?.current() || phase() !== 'ready' || !name().trim()) return;
  phase.set('saving');
  error.set('');
  try {
    const s = await rpc('project_settings', { name: name().trim(), about: about().trim() }, w);
    if (!d.current() || dialog.of(w)() !== d) return;
    w.run(() => {
      const i = info();
      if (i) info.set({ ...i, name: s.name, about: s.about || undefined });
      dialog.set(null);
    });
  } catch (e) {
    if (d.current() && dialog.of(w)() === d) {
      error.of(w).set((e as Error).message);
      phase.of(w).set('ready');
    }
  }
}

export function ProjectSettingsDialog() {
  return (
    <Dialog
      open={shown()}
      onOpenChange={({ open: o }) => !o && dialog.set(null)}
      accessibilityLabel={tr('projects.settings_title')}
      style={dialogBox(480)}
      class="m-auto gap-(--space-4) rounded-(--radius-xl) bg-surface-container-high p-(--space-6) shadow-lg"
      backdropClass="absolute inset-0 bg-scrim/40"
      testID="project-settings"
    >
      <Text class="text-(length:--type-title-large) leading-(--type-title-large-line) text-foreground">{tr('projects.settings_title')}</Text>
      <Scroll class="shrink" contentClass="gap-(--space-4)">
        <Labeled label={tr('projects.settings_name')}>
          <TextField
            value={name()}
            onChange={(value) => edit('name', value)}
            onSubmit={() => void save()}
            label={tr('projects.settings_name')}
            testID="project-settings-name"
          />
        </Labeled>
        <Labeled label={tr('projects.settings_about')}>
          <View class="gap-(--space-1)">
            <TextField
              value={about()}
              onChange={(value) => edit('about', value)}
              label={tr('projects.settings_about')}
              placeholder={tr('projects.settings_about_hint')}
              multiline
              testID="project-settings-about"
            />
            <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('projects.settings_about_note')}</Text>
          </View>
        </Labeled>
        <ProjectColourSection />
        <PageDomainsSection />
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
        <Button label={tr('common.cancel')} variant="text" onPress={() => dialog.set(null)} testID="project-settings-cancel" />
        <Button
          label={tr('projects.settings_save')}
          icon="check"
          disabled={phase() !== 'ready' || !name().trim()}
          onPress={() => void save()}
          testID="project-settings-save"
        />
      </View>
    </Dialog>
  );
}
