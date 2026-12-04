// What sends: Enter, or Ctrl/⌘+Enter, by the setting (Settings › Agent). The chat's composer and the feedback card's
// words hear their keys through here, so the two send alike, and neither sends on the Enter an input method takes.

/** The Enter keys, as the rich editor names them (Alt+Enter queues a message while the agent answers). */
export const SEND_KEYS = ['Enter', 'Shift-Enter', 'Mod-Enter', 'Alt-Enter'] as const;
export type EnterKey = (typeof SEND_KEYS)[number];
export type SendSetting = 'enter' | 'mod-enter';

/** Whether a press of `key` sends under the setting, or starts a new line. */
export const sends = (key: EnterKey, setting: SendSetting) => (setting === 'enter' ? key === 'Enter' : key === 'Mod-Enter');

/** How long (ms) after a composition ends an Enter is still taken as the one that ended it. */
const COMPOSED_MS = 80;

/** Whether an input method is composing: an Enter that confirms what it composes is the method's, neither sending nor
 * splitting. That Enter may be heard a turn after the press, when the composition it ended is over already, so one
 * that ended just now counts too. Feed it the input's composition changes; `dispose` when the input goes. */
export function imeGuard() {
  let confirming = false;
  let confirmed: ReturnType<typeof setTimeout> | undefined;
  return {
    change(composing: boolean) {
      clearTimeout(confirmed);
      confirming = true;
      if (!composing) confirmed = setTimeout(() => (confirming = false), COMPOSED_MS);
    },
    get active() {
      return confirming;
    },
    dispose() {
      clearTimeout(confirmed);
    },
  };
}
