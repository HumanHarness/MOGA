// Usage analytics, asked once (FR12): after the first launch's "what's new", a dialog says what would be sent and
// what never is, and takes a yes or a no. Nothing is sent before the answer, nor after a no. Settings › Diagnostics
// changes it later. The answer lives in the MOGA home (`analytics`, `set_analytics`), not in the Studio, so the command
// line and agents follow it too. A build without an analytics key never asks, and neither do the Studio tests:
// they set `moga.ask-analytics` = `off` in storage (only consent.test.tsx leaves it, to see the question).
import { signal, Storage, Text, View } from 'nsh';
import { Dialog } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Button } from '../ui/button';
import { Icon } from '../ui/icon';
import { dialogBox } from '../ui/dialog';
import { op, WEB } from '../api';
import { noteError, onStudioError } from '../log';
import { VERSION, whatsNewOpen } from './changelog';
import { splashDone } from './splash';
import { GuideLayer } from './guide';

/** feedbackText: the person's feedback is shared with the MOGA team (Settings › Diagnostics; off unless they turn it
 * on); share: what goes with each piece; shareAsked: whether they answered the question their first feedback brings. */
export type Share = { session: boolean; screenshot: boolean };
export type Analytics = { available: boolean; enabled: boolean | null; feedbackText?: boolean; share?: Share; shareAsked?: boolean };
/** Whether analytics can run in this build, and the person's answer (null: not asked yet). */
export const analytics = signal<Analytics | null>(null);
const asking = signal(false);

export const loadAnalytics = () =>
  op<Analytics>('analytics').then(
    (a) => (analytics.set(a), a),
    () => null,
  );

export async function setAnalytics(enabled: boolean) {
  analytics.set(await op<Analytics>('set_analytics', { enabled }));
  if (enabled) void track('app_opened', { platform: WEB ? 'web' : 'desktop', version: VERSION, web: WEB });
}

export async function setFeedbackText(enabled: boolean, share: Partial<Share> = {}) {
  analytics.set(await op<Analytics>('set_feedback_text', { enabled, ...share }));
}

/** Records usage only after opt-in. The engine checks consent again before any upload. */
export function track(event: string, props: Record<string, unknown> = {}) {
  if (analytics()?.enabled !== true) return;
  void op('track', { event, props }).catch(() => {});
}

// errors only the Studio met (a request that never reached MOGA, a failure in the Studio's own code) are counted like
// MOGA's: the step, the error's type, its reference and its stack's frames; never its message
onStudioError((e, ev) => track('error_hit', { where: ev, surface: 'studio', src: 'studio', kind: e.name, ref: e.ref, version: VERSION, stack: e.stack }));
// and what nothing caught, where the platform says so
const g = globalThis as { addEventListener?: (type: string, fn: (e: { error?: unknown; reason?: unknown }) => void) => void };
g.addEventListener?.('error', (e) => void (e.error && noteError('studio.uncaught', e.error)));
g.addEventListener?.('unhandledrejection', (e) => void noteError('studio.unhandled', e.reason ?? 'unhandled rejection'));

/** Called once the app is in: asks when this computer has not answered yet, else notes that the app opened. */
export async function askAnalytics() {
  const a = await loadAnalytics();
  if (!a?.available) return;
  // the Studio tests keep the question away (`moga.ask-analytics` = `off`), as `moga.launcher` keeps the start screen
  // away: unanswered, it takes the first press after launch on a machine whose MOGA home has not answered yet
  if (a.enabled === null && (await Storage.getItem('moga.ask-analytics').catch(() => null)) === 'off') return;
  if (a.enabled !== null) return track('app_opened', { platform: WEB ? 'web' : 'desktop', version: VERSION, web: WEB });
  // after the launch and after "what's new": one dialog at a time
  for (let k = 0; k < 600 && (!splashDone() || whatsNewOpen()); k++) await new Promise((r) => setTimeout(r, 100));
  asking.set(true);
}

function Line(props: { icon: 'check' | 'x'; text: string }) {
  return (
    <View class="flex-row gap-(--space-3)">
      <Icon name={props.icon} size={18} tone={props.icon === 'check' ? 'primary' : 'muted-foreground'} />
      <Text class="flex-1 text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{props.text}</Text>
    </View>
  );
}

export function AnalyticsDialog() {
  const answer = async (yes: boolean) => {
    asking.set(false);
    await setAnalytics(yes).catch(() => {});
  };
  return (
    <Dialog
      open={asking()}
      // closing it without an answer asks again next launch
      onOpenChange={({ open }) => !open && asking.set(false)}
      accessibilityLabel={tr('consent.title')}
      style={dialogBox(520)}
      class="m-auto gap-(--space-4) rounded-(--radius-xl) bg-surface-container-high p-(--space-6) shadow-lg"
      backdropClass="absolute inset-0 bg-scrim/40"
      testID="consent-dialog"
    >
      <View class="flex-row items-center gap-(--space-3)">
        <View class="h-10 w-10 items-center justify-center rounded-(--radius-full) bg-primary-container">
          <Icon name="chart-column-stacked" size={20} tone="on-primary-container" />
        </View>
        <Text class="flex-1 text-(length:--type-title-large) leading-(--type-title-large-line) text-foreground">{tr('consent.title')}</Text>
      </View>
      <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">{tr('consent.body')}</Text>
      <View class="gap-(--space-2)">
        <Line icon="check" text={tr('consent.sends')} />
        <Line icon="x" text={tr('consent.never')} />
      </View>
      <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('consent.later')}</Text>
      <View class="flex-row justify-end gap-(--space-2)">
        <Button label={tr('consent.no')} variant="text" onPress={() => void answer(false)} testID="consent-no" />
        <Button label={tr('consent.yes')} onPress={() => void answer(true)} testID="consent-yes" />
      </View>
      {/* the onboarding draws over the dialog while it is open */}
      <GuideLayer />
    </Dialog>
  );
}
