// PROTOTYPE (throwaway): whether the Studio shows its phone layout (phone.prototype.tsx): on iOS and Android, or with
// Storage `moga.prototype.phone` = on. Known before the window draws (`decided`), so it never swaps layouts under a
// live composer.
import { computed, signal, Storage } from 'nsh';
import { isAvailable } from 'nsh/mobile';

const forced = signal(false);
export const decided = signal(isAvailable);
if (!isAvailable)
  void Storage.getItem('moga.prototype.phone').then((v) => {
    forced.set(v === 'on');
    decided.set(true);
  });
export const phone = computed(() => isAvailable || forced());
