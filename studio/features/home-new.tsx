// 新建工程 from the Home: its name, and where it goes. On this computer, in the MOGA home (the default) or in one of
// the folders projects are kept in (the place picked in the sidebar first); or in the cloud, one's own space or an
// organization's, where it is made here and saved to that space as it opens (cloud_save), so it opens on every device.
// The places are chips on fills, the picked one on the tonal fill: no outlines.
import { Text, View } from 'nsh';
import { Dialog } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Button } from '../ui/button';
import { Chip } from '../ui/chip';
import { TextField } from '../ui/field';
import { dialogBox } from '../ui/dialog';
import { rpc, WEB } from '../api';
import { uiLocale } from '../store';
import { here, scoped, type Win } from '../scope';
import { account } from './account';
import { myOrgs } from './org-data';
import { enter } from './home-data';
import { busy, cloudStatusNow } from './cloud-sync';
import { folderName, homeView, indexed, viewFolder, viewOrg } from './home-nav';
import { errorWords } from './error-words';
import { tellError } from '../error-notice';

/** Where a new project goes: '' the MOGA home, `folder:<dir>`, `cloud` one's own space, `org:<id>` an organization's. */
type Place = '' | `folder:${string}` | 'cloud' | `org:${string}`;

const open = scoped(false);
const name = scoped('');
const place = scoped<Place>('');
const problem = scoped('');
const making = scoped(false);

/** Opens the dialog, the place the sidebar has picked chosen first. */
export function newProject() {
  const v = homeView();
  const f = viewFolder(v);
  const g = viewOrg(v);
  place.set(f ? `folder:${f}` : g ? `org:${g}` : v === 'cloud' && account() ? 'cloud' : '');
  name.set('');
  problem.set('');
  open.set(true);
}

/** The folder a project named `n` is made in, in folder `dir` (its own separator). */
const inside = (dir: string, n: string) => `${dir}${dir.includes('\\') ? '\\' : '/'}${n.replace(/[\\/:*?"<>|]/g, '-')}`;

async function make() {
  const n = name().trim();
  if (!n || making()) return;
  const w = here();
  const at = place();
  making.set(true);
  try {
    const dir = at.startsWith('folder:') ? inside(at.slice(7), n) : undefined;
    const p = await rpc('new_project', { name: n, lang: uiLocale(), ...(dir ? { dir } : {}) }, w);
    // in the cloud: saved to its space as soon as a window is on it, while the first-run look and layout are asked, not
    // after; the rail follows the save from its start (connecting) to the room joined, not at its next ask. A refusal is
    // said, or the project stays on this computer with nothing to say so (Free's limit is told by api.ts opFailed)
    const save =
      at === 'cloud' || at.startsWith('org:')
        ? (win: Win) => {
            win.run(() => busy.set(true));
            void rpc('cloud_save', at === 'cloud' ? {} : { space: at.slice(4) }, win)
              .catch((e: unknown) => win.run(() => tellError(errorWords(e), e)))
              .finally(() => win.run(() => (busy.set(false), cloudStatusNow())));
          }
        : undefined;
    await w.run(() => (open.set(false), enter(p.id, save)));
  } catch (e) {
    w.run(() => problem.set(errorWords(e)));
  } finally {
    w.run(() => making.set(false));
  }
}

export function NewProjectDialog() {
  const places = (): { value: Place; label: string; icon: 'house' | 'folder' | 'cloud' | 'users' }[] => [
    { value: '', label: tr('home.place_home'), icon: 'house' },
    ...(WEB ? [] : indexed().map((d) => ({ value: `folder:${d}` as Place, label: folderName(d), icon: 'folder' as const }))),
    ...(account() ? [{ value: 'cloud' as Place, label: tr('cloud.mine'), icon: 'cloud' as const }] : []),
    ...(myOrgs() ?? []).map((o) => ({ value: `org:${o.id}` as Place, label: o.name, icon: 'users' as const })),
  ];
  const where = () => {
    const at = place();
    if (at === 'cloud' || at.startsWith('org:')) return tr('home.place_cloud_body');
    if (at.startsWith('folder:')) return inside(at.slice(7), name().trim() || tr('launcher.name_hint'));
    return tr('home.place_home_body');
  };
  return (
    <Dialog
      open={open()}
      onOpenChange={({ open: o }) => !o && open.set(false)}
      accessibilityLabel={tr('projects.new')}
      style={dialogBox(480)}
      class="m-auto gap-(--space-5) rounded-(--radius-xl) bg-surface-container-high p-(--space-7) shadow-lg"
      backdropClass="absolute inset-0 bg-scrim/40"
      testID="home-new"
    >
      <Text class="text-(length:--type-title-large) leading-(--type-title-large-line) text-foreground">{tr('projects.new')}</Text>
      <TextField
        value={name()}
        onChange={name.set}
        onSubmit={() => void make()}
        autoFocus
        label={tr('launcher.name')}
        placeholder={tr('launcher.name_hint')}
        testID="launch-field"
      />
      <View class="gap-(--space-2)">
        <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground">{tr('home.place')}</Text>
        <View class="flex-row flex-wrap gap-(--space-2)" testID="home-new-places">
          {places().map((p) => (
            <Chip
              label={p.label}
              icon={p.icon}
              size="md"
              selected={place() === p.value}
              tone="raised"
              onPress={() => place.set(p.value)}
              testID={`home-new-place-${p.value || 'home'}`}
            />
          ))}
        </View>
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground line-clamp-2" testID="home-new-where">
          {where()}
        </Text>
      </View>
      <If when={problem()}>
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive" testID="launch-problem">
          {problem()}
        </Text>
      </If>
      <View class="flex-row justify-end gap-(--space-2)">
        <Button label={tr('common.cancel')} variant="text" onPress={() => open.set(false)} testID="home-new-cancel" />
        <Button label={tr('launcher.create')} disabled={!name().trim() || making()} onPress={() => void make()} testID="launch-go" />
      </View>
    </Dialog>
  );
}
