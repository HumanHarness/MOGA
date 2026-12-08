// With the chat off the rail, the person works with an agent of their own (MCP, the CLI): the notes they keep wait in a
// batch, and this button by 批注 hands the batch to that agent at once (hand_feedback), the way a review's comments go
// together. The agent waits for it with wait_feedback.
import { View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Button, Hint } from '../ui/button';
import { here } from '../scope';
import { op } from '../api';
import { composition, refresh, timeline } from '../store';

/** The notes kept for the batch on the composition in front. */
export const held = () => (timeline()?.notes ?? []).filter((n) => n.held).length;

/** Hands the batch on this composition to the person's agent, all at once. */
export async function handFeedback() {
  const w = here();
  const r = await op<{ handed: number }>('hand_feedback', { composition: composition() });
  await w.run(refresh);
  return r.handed;
}

/** 交给 Agent · n, by 批注 while a batch waits. */
export function HandFeedback() {
  return (
    <If when={held() > 0}>
      <View tooltip={<Hint>{tr('feedback.hand_hint')}</Hint>}>
        <Button label={tr('feedback.hand', { n: held() })} icon="send" variant="filled" onPress={() => void handFeedback()} testID="hand-feedback" />
      </View>
    </If>
  );
}
