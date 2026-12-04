// Whether a window shows the phone layout (features/phone.tsx): one section at a time with a bar at the foot instead of
// the rail and panels. On a phone (the iOS and Android apps, and a browser in the phone idiom), or on any screen with
// Storage `moga.phone` = on (the pictures and tests take a phone's size in a desktop browser). Known before the window
// draws (`decided`), so a live composer is never swapped for another layout under the person's thumb.
import { computed, platform, signal, Storage } from 'nsh';

const onPhone = platform.idiom === 'phone';
const forced = signal(false);
export const decided = signal(onPhone);
if (!onPhone)
  void Storage.getItem('moga.phone').then((v) => {
    forced.set(v === 'on');
    decided.set(true);
  });
export const phone = computed(() => onPhone || forced());
