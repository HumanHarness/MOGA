// What Return does in the chat's composer and the feedback card's words (studio/ui/send-keys.ts): the setting on a
// desktop or with a keyboard of keys; on a touch screen with only the on-screen keyboard (an iPad's, which has no
// Shift+Return), Return starts a line and the send button sends.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sendKeyFor, sends, SEND_KEYS, type EnterKey, type SendSetting } from '../studio/ui/send-keys.ts';

const sending = (setting: SendSetting, touch: boolean, keyboard: boolean) => SEND_KEYS.filter((k: EnterKey) => sends(k, sendKeyFor(setting, touch, keyboard)));

test('on a desktop the setting decides, keyboard heard or not', () => {
  for (const keyboard of [false, true]) {
    assert.deepEqual(sending('enter', false, keyboard), ['Enter']);
    assert.deepEqual(sending('mod-enter', false, keyboard), ['Mod-Enter']);
  }
});

test('on a touch screen with only the on-screen keyboard, Return starts a line', () => {
  assert.equal(sendKeyFor('enter', true, false), 'mod-enter');
  assert.equal(sends('Enter', sendKeyFor('enter', true, false)), false);
  assert.equal(sends('Shift-Enter', sendKeyFor('enter', true, false)), false);
  assert.equal(sends('Enter', sendKeyFor('mod-enter', true, false)), false);
});

test('on a touch screen with a keyboard of keys heard, the setting holds again', () => {
  assert.deepEqual(sending('enter', true, true), ['Enter']);
  assert.deepEqual(sending('mod-enter', true, true), ['Mod-Enter']);
});
