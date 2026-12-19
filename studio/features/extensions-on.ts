// Extensions are an experiment: nothing of theirs shows or runs in the Studio until the person turns them on in Settings
// (docs/decisions/tool-panels.md). Kept on this device for all its project windows.
import { signal, Storage } from 'nsh';

const KEY = 'moga.extensions';
export const extensionsOn = signal(false);
let chose = false;
export function setExtensionsOn(on: boolean) {
  chose = true;
  extensionsOn.set(on);
  void Storage.setItem(KEY, String(on));
}
/** Once the choice kept on this device was read. */
export const extensionsKnown = Storage.getItem(KEY).then((v) => {
  if (!chose) extensionsOn.set(v === 'true');
});
