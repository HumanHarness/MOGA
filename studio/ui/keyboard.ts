// Whether a keyboard of keys is at hand on a touch screen (an iPad's Magic Keyboard), which decides what Return does in
// the chat's composer and the feedback card's words (`sendKeyFor` in send-keys.ts). No platform says so, and the keys
// the app hears carry no `code`, so it is learned from the keys themselves: a shortcut the keymap ran, Ctrl/⌘ or Alt
// with Enter, or an arrow in the composer, none of which the on-screen keyboard has. Until one is heard, Return starts
// a line; once one is, it does as the setting says for as long as the app runs (a keyboard taken away later is not
// noticed until the app opens again).
import { signal } from 'nsh';
import { TOUCH } from './touch';
import { sendKeyFor, type SendSetting } from './send-keys';

const heard = signal(false);

/** A key only a keyboard of keys has was pressed. */
export function heardKeyboard() {
  if (!heard()) heard.set(true);
}

/** The keys that send now under the setting (Settings › Agent), on this screen with what keyboard was heard. */
export const sendKeyNow = (setting: SendSetting): SendSetting => sendKeyFor(setting, TOUCH, heard());
