// The project settings' 色彩管理 (docs/decisions/colour.md#project-colour): MOGA's built-in colour management, or the
// OpenColorIO config the project keeps a copy of, with its working space. Choosing a config asks for its folder (the
// system's picker on the desktop, which MOGA copies from; the browser's in the web version, whose files are sent
// whole); where nothing can ask, its path is typed. Every choice goes through set_project_colour, which checks it
// before writing, so what cannot be used is said here and nothing changes.
import { Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { ColourViews, ProjectColour } from '../../core/project-colour.ts';
import { rpc, stillInProject, WEB } from '../api';
import { Button } from '../ui/button';
import { TextField } from '../ui/field';
import { Picker } from '../ui/select';
import { here, scoped } from '../scope';
import { pickConfigInBrowser, pickFolder } from './folder';
import { Labeled } from './account';
import { heardProjectColour } from './media-colour';
import { showColourViews } from './monitor-view';

const colour = scoped<ProjectColour | null>(null);
/** The config's displays and views, for the delivery view (colour_views). */
const views = scoped<ColourViews | null>(null);
const busy = scoped(false);
const error = scoped('');
/** The path field, shown where no picker can ask (Linux, a MOGA on another computer). */
const typing = scoped(false);
const typed = scoped('');

type Answer = Promise<ProjectColour>;

/** Runs one colour operation for this window while it still holds its project, and shows what it answers. */
async function act(call: () => Answer, w = here()) {
  const current = stillInProject(w);
  w.run(() => {
    busy.set(true);
    error.set('');
  });
  const next = call();
  try {
    const c = await next;
    if (current())
      w.run(() => {
        colour.set(c);
        heardProjectColour(c);
      });
    // the views change with the config and working space; the preview's monitor view follows at once
    if (current()) void readViews(w);
  } catch (e) {
    if (current()) error.of(w).set((e as Error).message);
  } finally {
    if (current()) busy.of(w).set(false);
  }
}

async function readViews(w = here(), call: () => Promise<ColourViews> = () => rpc('colour_views', {}, w)) {
  const current = stillInProject(w);
  try {
    const v = await call();
    if (current()) w.run(() => views.set(v));
    if (current()) showColourViews(v, w);
  } catch (e) {
    if (current()) error.of(w).set((e as Error).message);
  }
}

/** The delivery view chosen (or none, MOGA's own output), through set_delivery_view. */
function chooseDelivery(value: string) {
  const w = here();
  error.set('');
  const [display, view] = value ? (JSON.parse(value) as [string, string]) : [];
  void readViews(w, () => rpc('set_delivery_view', display ? { display, view } : { none: true }, w));
}

/** Reads the project's colour management afresh (the dialog opening). */
export function readProjectColour() {
  colour.set(null);
  typing.set(false);
  typed.set('');
  views.set(null);
  void act(() => rpc('project_colour', {}));
}

async function chooseConfig() {
  const w = here();
  if (WEB) {
    const picked = await pickConfigInBrowser().catch((e: Error) => (error.of(w).set(e.message), null));
    if (picked) void act(() => rpc('set_project_colour', { files: picked.files, name: picked.name }, w), w);
    return;
  }
  const dir = await pickFolder();
  if (dir === 'unavailable') typing.of(w).set(true);
  else if (dir) void act(() => rpc('set_project_colour', { config: dir }, w), w);
}

const useTyped = () => {
  const config = typed().trim();
  if (config) void act(() => rpc('set_project_colour', { config }));
};

function problemText(c: Extract<ProjectColour, { mode: 'config' }>): string {
  const p = c.problem;
  if (!p) return '';
  if (p.code === 'ocio/stale') return tr('projects.colour_stale', { space: c.working });
  return tr('projects.colour_problem', { why: p.message });
}

const small = 'text-(length:--type-body-small) leading-(--type-body-small-line)';

export function ProjectColourSection() {
  const c = () => colour();
  const config = () => {
    const v = c();
    return v?.mode === 'config' ? v : null;
  };
  const items = () => (config()?.choices ?? []).map((ch) => ({ value: ch.name, title: ch.name, disabled: !ch.ok }));
  const v = () => {
    const x = views();
    return x?.mode === 'config' ? x : null;
  };
  // a film is delivered through a view for a screen: one that ends in linear light, a log curve or data is not offered
  const deliveries = () => [
    { value: '', title: tr('projects.colour_delivery_none') },
    ...(v()?.views ?? [])
      .filter((x) => x.output !== 'not-display')
      .map((x) => ({
        value: JSON.stringify([x.display, x.view]),
        title: `${x.display} · ${x.view}`,
        disabled: !x.usable,
        badge: x.output === 'hdr' ? 'HDR' : undefined,
      })),
  ];
  const delivery = () => v()?.delivery;
  return (
    <Labeled label={tr('projects.colour')}>
      <View class="gap-(--space-2)" testID="project-colour">
        {c()?.mode === 'built-in' ? (
          <View class="gap-(--space-1)">
            <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground" testID="project-colour-mode">
              {tr('projects.colour_builtin')}
            </Text>
            <Text class={`${small} text-muted-foreground`}>{tr('projects.colour_builtin_note')}</Text>
          </View>
        ) : null}
        {config() ? (
          <View class="gap-(--space-2)">
            <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground" testID="project-colour-mode">
              {`${config()!.name ?? config()!.config}${config()!.version ? ` · OCIO ${config()!.version}` : ''}`}
            </Text>
            {config()!.choices ? (
              <View class="gap-(--space-1)">
                <Picker
                  label={tr('projects.colour_working')}
                  items={items()}
                  value={config()!.workingSpace?.name ?? config()!.working}
                  onChange={(working) => void act(() => rpc('set_project_colour', { working }))}
                  outlined
                  grow
                  testID="project-colour-working"
                />
                <Text class={`${small} text-muted-foreground`}>{tr('projects.colour_working_note')}</Text>
              </View>
            ) : null}
            {v() ? (
              <View class="gap-(--space-1)">
                <Text class={`${small} text-muted-foreground`}>{tr('projects.colour_delivery')}</Text>
                <Picker
                  label={tr('projects.colour_delivery')}
                  items={deliveries()}
                  value={delivery() ? JSON.stringify([delivery()!.display, delivery()!.view]) : ''}
                  onChange={chooseDelivery}
                  outlined
                  grow
                  testID="project-colour-delivery"
                />
                <Text class={`${small} ${delivery()?.problem ? 'text-destructive' : 'text-muted-foreground'}`} testID="project-colour-delivery-note">
                  {delivery()?.problem
                    ? tr('projects.colour_delivery_problem', { view: `${delivery()!.display} · ${delivery()!.view}`, why: delivery()!.problem! })
                    : tr('projects.colour_delivery_note')}
                </Text>
              </View>
            ) : null}
            {problemText(config()!) ? (
              <Text class={`${small} text-destructive`} testID="project-colour-problem">
                {problemText(config()!)}
              </Text>
            ) : null}
          </View>
        ) : null}
        {typing() ? (
          <View class="flex-row items-end gap-(--space-2)">
            <View class="grow">
              <TextField value={typed()} onChange={(v) => typed.set(v)} onSubmit={useTyped} label={tr('projects.colour_path')} testID="project-colour-path" />
            </View>
            <Button label={tr('projects.colour_use')} variant="tonal" disabled={busy() || !typed().trim()} onPress={useTyped} testID="project-colour-use" />
          </View>
        ) : null}
        {error() ? (
          <Text class={`${small} text-destructive`} testID="project-colour-error">
            {error()}
          </Text>
        ) : null}
        <View class="flex-row flex-wrap gap-(--space-2)">
          <Button
            label={tr('projects.colour_choose')}
            icon="folder-input"
            variant="tonal"
            disabled={busy() || !c()}
            onPress={() => void chooseConfig()}
            testID="project-colour-choose"
          />
          {config() ? (
            <Button
              label={tr('projects.colour_reset')}
              variant="text"
              disabled={busy()}
              onPress={() => void act(() => rpc('reset_project_colour', {}))}
              testID="project-colour-reset"
            />
          ) : null}
        </View>
      </View>
    </Labeled>
  );
}
