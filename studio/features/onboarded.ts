// Whether this person has been through the onboarding on this device, to its end or skipped (guide.tsx endGuide). Until
// then the Home offers it (first-time.tsx), and 更新日志 greets nobody with what is new (changelog.tsx).
import { signal, Storage } from 'nsh';

const KEY = 'moga.onboarded';
/** Null until the device's answer is read. */
export const onboarded = signal<boolean | null>(null);
/** The device's answer, read once as the app starts. */
export const onboardedBefore: Promise<boolean> = Storage.getItem(KEY)
  .then((v) => !!v)
  .catch(() => false);
void onboardedBefore.then((v) => onboarded() ?? onboarded.set(v));

export function setOnboarded() {
  onboarded.set(true);
  void Storage.setItem(KEY, '1');
}
