// Which side of 反馈 the person last turned to (docs/decisions/feedback.md#feedback-panel): 批注 or 对话. It imports
// only the panel registry, so the store and the features that quote into the composer can bring the conversation
// forward while the app is still loading; what the panel shows also follows the agent mode (agent-access.tsx hubShown).
import { open } from '../panels';
import { scoped } from '../scope';

export type HubView = 'feedback' | 'chat';
/** The side the person last turned to in this window; null until they do (the agent mode picks one). */
export const hubView = scoped<HubView | null>(null);

/** Brings the conversation forward: its side of 反馈, the panel shown. */
export function showChat() {
  hubView.set('chat');
  open('chat');
}
/** Brings the feedback forward: its side of 反馈, the panel shown. */
export function showFeedback() {
  hubView.set('feedback');
  open('chat');
}
