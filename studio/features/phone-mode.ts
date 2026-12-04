// Whether a window shows the phone layout (features/phone.tsx): one section at a time with a bar at the foot instead of
// the rail and panels. On a phone (the iOS and Android apps, and a browser in the phone idiom), or on any screen with
// Storage `moga.phone` = on (the pictures and tests take a phone's size in a desktop browser). Known before the window
// draws (`decided`), so a live composer is never swapped for another layout under the person's thumb.
import { computed, platform, signal, Storage } from 'nsh';
import { scoped } from '../scope';

const onPhone = platform.idiom === 'phone';
const forced = signal(false);
export const decided = signal(onPhone);
if (!onPhone)
  void Storage.getItem('moga.phone').then((v) => {
    forced.set(v === 'on');
    decided.set(true);
  });
export const phone = computed(() => onPhone || forced());

/** The five sections in the phone's bottom bar, in order. */
export const PHONE_SECTIONS = ['chat', 'library', 'history', 'exports', 'settings'] as const;
export type PhoneSectionId = (typeof PHONE_SECTIONS)[number];

/** The section showing on a phone, by its place in the bar. */
export const phoneSection = scoped(0);
/** Whether the phone's full-screen preview is open over the active section. */
export const phonePreviewOpen = scoped(false);
/** The id of the section showing in the phone's bar. */
export const phoneSectionId = (): PhoneSectionId => PHONE_SECTIONS[phoneSection()] ?? 'chat';
/** Shows a section by its id (`chat`, `library`, `history`, `exports`, `settings`) and closes any open preview. */
export function showSection(id: string) {
  phonePreviewOpen.set(false);
  const k = PHONE_SECTIONS.indexOf(id as PhoneSectionId);
  if (k >= 0) phoneSection.set(k);
}
/** Opens the full-screen preview on a phone. */
export const openPhonePreview = () => phonePreviewOpen.set(true);
/** Closes the full-screen preview on a phone, returning to the section behind it. */
export const closePhonePreview = () => phonePreviewOpen.set(false);
