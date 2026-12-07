// The preview header's word on a refresh of the frame (an edit written, a restore, an agent's change): the frame on
// screen stays while the stage draws the new one, so a refresh that lands within a second is never mentioned. Slower,
// a small ring turns here; failed, a warning that retries when pressed (the details stay one press away in the toast).
// The cover over the frame (StageSkeleton in preview.tsx) is only for a stage with nothing drawn yet.
import { View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Hint, IconButton } from '../ui/button';
import { CircularProgress } from '../ui/progress';
import { failed, ready, refreshSlow, retry, trace } from './preview-stage';

export function StageRefresh() {
  const broke = () => ready() && failed();
  return (
    <>
      <If when={ready() && refreshSlow() && !failed()}>
        <View
          class="h-8 w-8 items-center justify-center"
          accessibilityLabel={tr('preview.refreshing')}
          tooltip={<Hint>{tr('preview.refreshing')}</Hint>}
          testID="stage-refreshing"
        >
          <CircularProgress size={16} />
        </View>
      </If>
      <If when={broke()}>
        <IconButton
          icon="circle-exclamation-point"
          label={tr('preview.refresh_failed', { step: tr(`preview.step.${trace()?.error?.step ?? 'stage'}`) })}
          size="sm"
          tone="destructive"
          onPress={retry}
          testID="stage-refresh-failed"
        />
      </If>
    </>
  );
}
