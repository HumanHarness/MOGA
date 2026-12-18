// The preview's monitor view (docs/decisions/colour.md#views): which display and view of the project's colour
// configuration this computer's preview shows, and a bypass that shows MOGA's own output for a while. A chip in the
// preview header says the view in use (filled while bypassed, so the bypass is never taken for the view); its panel
// chooses. Both go through set_monitor_view, kept on this device: nothing here changes the project or a delivery,
// which the project settings' 交付视图 chooses (project-colour.tsx). Shown only on a project with a config.
import { signal, Text, View } from 'nsh';
import { Popover } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import type { ColourViews, ViewChoice } from '../../core/project-colour.ts';
import { base, projectRead, rpc, stillInProject } from '../api';
import { Hint } from '../ui/button';
import { Icon } from '../ui/icon';
import { Picker } from '../ui/select';
import { Switch } from '../ui/switch';
import { here, scopedComputed } from '../scope';

type Config = Extract<ColourViews, { mode: 'config' }>;

/** The project's views as colour_views last answered, per window's project. */
const state = scopedComputed(() => ({ base: base(), views: signal<ColourViews | null>(null), error: signal('') }));

export const colourViews = () => state().views();
const configViews = (): Config | null => {
  const v = colourViews();
  return v?.mode === 'config' ? v : null;
};

/** Reads the views afresh: on opening a project (api.ts projectRead), after its config changed, and when the panel
 * opens. */
export function readColourViews(w = here()) {
  const s = state.of(w)();
  const current = stillInProject(w);
  void rpc('colour_views', {}, w).then(
    (v) => current() && s.views.set(v),
    (e: Error) => current() && s.error.set(e.message),
  );
}

projectRead.hear = (s) => readColourViews(s);

/** What colour_views answered after a choice made elsewhere (the project settings): the header follows at once. */
export const showColourViews = (v: ColourViews, w = here()) => state.of(w)().views.set(v);

const label = (v: { display: string; view: string }) => `${v.display} · ${v.view}`;
const key = (v: { display: string; view: string }) => JSON.stringify([v.display, v.view]);

async function choose(input: { display?: string; view?: string; bypass?: boolean }) {
  const w = here();
  const s = state.of(w)();
  const current = stillInProject(w);
  s.error.set('');
  try {
    const v = await rpc('set_monitor_view', input, w);
    if (current()) s.views.set(v);
  } catch (e) {
    if (current()) s.error.set((e as Error).message);
  }
}

const items = (views: ViewChoice[]) =>
  views.map((v) => ({
    value: key(v),
    title: label(v),
    disabled: !v.usable,
    badge: v.output === 'hdr' ? 'HDR' : v.output === 'not-display' ? tr('preview.view_not_display') : undefined,
  }));

export const hasMonitorView = () => !!configViews()?.views.length;

export function MonitorView(props: { compact?: boolean }) {
  const open = signal(false);
  const c = () => configViews()!;
  const bypass = () => c().monitor.bypass;
  const now = () => (bypass() ? tr('preview.view_bypass') : label(c().monitor));
  const hint = () => `${tr('preview.view')} · ${now()}`;
  return (
    <Popover
      open={open()}
      onOpenChange={({ open: o }) => {
        open.set(o);
        if (o) readColourViews();
      }}
      placement="bottom"
      align="end"
      offset={6}
      popupClass="w-80 gap-(--space-4) rounded-(--radius) bg-surface-container-highest p-(--space-4) shadow-lg"
      trigger={
        <View
          testID="preview-view"
          accessibilityLabel={hint()}
          tooltip={<Hint off={open()}>{hint()}</Hint>}
          class={`h-8 min-w-0 shrink flex-row items-center justify-center gap-(--space-2) rounded-(--radius-full) ${props.compact ? 'w-8' : 'px-(--space-3)'} ${bypass() ? 'bg-secondary-container' : 'bg-surface-container-high hover:bg-accent'}`}
        >
          <Icon name="monitor" size={16} tone={bypass() ? 'on-secondary-container' : 'muted-foreground'} />
          <If when={!props.compact}>
            <Text testID="preview-view-now" class="min-w-0 shrink truncate text-(length:--type-label-medium) font-medium text-foreground">
              {now()}
            </Text>
            <Icon name="chevron-down" size={16} tone="muted-foreground" />
          </If>
        </View>
      }
    >
      <View class="gap-(--space-2)">
        <Text class="text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-foreground">{tr('preview.view')}</Text>
        <Picker
          label={tr('preview.view')}
          items={items(c().views)}
          value={c().monitor.display ? key(c().monitor) : null}
          onChange={(v) => {
            const [display, view] = JSON.parse(v) as [string, string];
            void choose({ display, view, bypass: false });
          }}
          outlined
          grow
          testID="preview-view-pick"
        />
        <If when={c().monitor.lost}>
          <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID="preview-view-lost">
            {tr('preview.view_lost', { view: label(c().monitor.lost!) })}
          </Text>
        </If>
      </View>
      <View class="flex-row items-center justify-between gap-(--space-3)">
        <View class="shrink gap-(--space-1)">
          <Text class="text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-foreground">{tr('preview.view_bypass')}</Text>
          <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('preview.view_bypass_note')}</Text>
        </View>
        <Switch checked={bypass()} onChange={(on) => void choose({ bypass: on })} label={tr('preview.view_bypass')} testID="preview-view-bypass" />
      </View>
      <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
        {c().delivery && !c().delivery!.problem ? tr('preview.view_delivery', { view: label(c().delivery!) }) : tr('preview.view_delivery_none')}
      </Text>
      <If when={state().error()}>
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive" testID="preview-view-error">
          {state().error()}
        </Text>
      </If>
    </Popover>
  );
}
