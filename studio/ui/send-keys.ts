// What sends: Enter, or Ctrl/⌘+Enter, by the setting (Settings › Agent). The chat's composer and the feedback card's
// words hear their keys through here, so the two send alike, and neither sends on the Enter an input method takes. On a
// touch screen with only the on-screen keyboard, Return starts a line in both and the send button sends.

/** The Enter keys, as the rich editor names them (Alt+Enter queues a message while the agent answers). */
export const SEND_KEYS = ['Enter', 'Shift-Enter', 'Mod-Enter', 'Alt-Enter'] as const;
export type EnterKey = (typeof SEND_KEYS)[number];
export type SendSetting = 'enter' | 'mod-enter';

/** The keys that send now. On a touch screen with no keyboard of keys heard yet (an iPad's own keyboard has no
 * Shift+Return, so an Enter that sent would leave no way to start a line), Return starts a line whatever the setting and
 * the send button sends, as Ctrl/⌘+Enter does: the 'mod-enter' keys. A keyboard of keys (an iPad's Magic Keyboard) is
 * only known once a key that the on-screen keyboard has not is heard (`ui/keyboard.ts`), and from then on the setting
 * holds again, so it keeps Enter to send. */
export const sendKeyFor = (setting: SendSetting, touch: boolean, keyboard: boolean): SendSetting => (touch && !keyboard ? 'mod-enter' : setting);

/** Whether a press of `key` sends under the keys that send now (`sendKeyFor`), or starts a new line. */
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
