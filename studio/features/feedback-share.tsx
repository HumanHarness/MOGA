// Sharing feedback with the MOGA team (FR12), asked once: a person's first comment or good or bad mark, with usage
// analytics on, brings a dialog that says what would go and lets them pick what goes with each piece of feedback (the
// conversation before it, the frame it was given on). A yes shares that first one too; either answer is kept in the
// MOGA home (`set_feedback_text`), and Settings › Diagnostics changes it later (ShareOptions).
import { signal, Text, View } from 'nsh';
import { Dialog } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Button } from '../ui/button';
import { Icon } from '../ui/icon';
import { Switch } from '../ui/switch';
import { dialogBox } from '../ui/dialog';
import { rpc } from '../api';
import { here } from '../scope';
import { analytics, setFeedbackText, type Share } from './consent';

/** The feedback that brought the question, while it is open. */
const asking = signal<string | null>(null);
const picked = signal<Share>({ session: true, screenshot: true });

/** After a person's feedback is saved: asks once, when analytics is on and nothing was answered yet. */
export function askShare(id: string | undefined) {
  const a = analytics();
  if (!id || !a?.available || a.enabled !== true || a.shareAsked) return;
  picked.set({ session: true, screenshot: true });
  asking.set(id);
}

/** The two things that may go with each piece of feedback, as switches. */
export function ShareOptions(props: { value: Share; onChange: (v: Share) => void; disabled?: boolean; testID?: string }) {
  const row = (k: keyof Share, icon: 'message-square' | 'image') => (
    <View class="flex-row items-start gap-(--space-3)" testID={`${props.testID}-${k}`}>
      <Icon name={icon} size={18} tone="muted-foreground" />
      <View class="flex-1 gap-(--space-1)">
        <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{tr(`share.${k}`)}</Text>
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr(`share.${k}_body`)}</Text>
      </View>
      <Switch
        checked={props.value[k]}
        disabled={props.disabled}
        label={tr(`share.${k}`)}
        onChange={(on) => props.onChange({ ...props.value, [k]: on })}
        testID={`${props.testID}-${k}-switch`}
      />
    </View>
  );
  return (
    <View class="gap-(--space-3)" testID={props.testID}>
      {row('session', 'message-square')}
      {row('screenshot', 'image')}
    </View>
  );
}

export function FeedbackShareDialog() {
  const answer = async (yes: boolean) => {
    const w = here();
    const id = asking();
    asking.set(null);
    try {
      await setFeedbackText(yes, picked());
      if (yes && id) await rpc('share_feedback', { id }, w);
    } catch {
      /* the answer is asked again with the next feedback */
    }
  };
  return (
    <Dialog
      open={!!asking()}
      // closing it without an answer asks again with the next feedback
      onOpenChange={({ open }) => !open && asking.set(null)}
      accessibilityLabel={tr('share.title')}
      style={dialogBox(520)}
      class="m-auto gap-(--space-4) rounded-(--radius-xl) bg-surface-container-high p-(--space-6) shadow-lg"
      backdropClass="absolute inset-0 bg-scrim/40"
      testID="share-dialog"
    >
      <View class="flex-row items-center gap-(--space-3)">
        <View class="h-10 w-10 items-center justify-center rounded-(--radius-full) bg-primary-container">
          <Icon name="heart" size={20} tone="on-primary-container" />
        </View>
        <Text class="flex-1 text-(length:--type-title-large) leading-(--type-title-large-line) text-foreground">{tr('share.title')}</Text>
      </View>
      <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">{tr('share.body')}</Text>
      <ShareOptions value={picked()} onChange={(v) => picked.set(v)} testID="share-options" />
      <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('consent.later')}</Text>
      <View class="flex-row justify-end gap-(--space-2)">
        <Button label={tr('share.no')} variant="text" onPress={() => void answer(false)} testID="share-no" />
        <Button label={tr('share.yes')} onPress={() => void answer(true)} testID="share-yes" />
      </View>
    </Dialog>
  );
}
