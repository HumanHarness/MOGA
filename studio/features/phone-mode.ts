// Whether a window shows the phone layout (features/phone.tsx): one section at a time with a bar at the foot instead of
// the rail and panels. On a phone (the iOS and Android apps, and a browser in the phone idiom), or on any screen with
// Storage `moga.phone` = on (the pictures and tests take a phone's size in a desktop browser). Known before the window
// draws (`decided`), so a live composer is never swapped for another layout under the person's thumb.
import { cleanup, computed, platform, signal, Storage } from 'nsh';
import { createNavStack, type NavStackState } from 'nsh/base';
import { BackHandler } from 'nsh/mobile';
import { perScope, scoped } from '../scope';

const onPhone = platform.idiom === 'phone';
const forced = signal(false);
export const decided = signal(onPhone);
if (!onPhone)
  void Storage.getItem('moga.phone').then((v) => {
    forced.set(v === 'on');
    decided.set(true);
  });
export const phone = computed(() => onPhone || forced());

/** Android's back button, for as long as the calling component is drawn: `run` says whether it took the press. Only
 * Android has one: elsewhere nothing is registered, since nsh/mobile's `BackHandler` has no `on` on the web, where a
 * browser can show the phone layout (a phone's browser, or `moga.phone` = on) and calling it blanked the window (#617). */
export function onBack(run: () => boolean) {
  if (platform.os === 'android') cleanup(BackHandler.on('press', run));
}

/** The five sections in the phone's bottom bar, in order, under the stage that is always at the top. The conversation
 * is not one of them: it is a drawer over them (`chatOpen`), so the stage stays in sight while the person talks. */
export const PHONE_SECTIONS = ['library', 'feedback', 'history', 'exports', 'settings'] as const;
export type PhoneSectionId = (typeof PHONE_SECTIONS)[number];

/** Routes in the phone's native navigation stack (`NavStack`): the stage and bar at the root, and secondary pages
 * pushed over it with the platform's own transition (iOS UINavigationController swipe-back, Android predictive back).
 * `preview` is a text (a document, the tokens) read full screen: what plays is shown by the stage at the top. */
export type PhoneRoute = { kind: 'tabs' } | { kind: 'preview' } | { kind: 'settings'; section: string };

/** This window's phone navigation stack, starting at the bottom-bar tabs shell. */
export const phoneStack: () => NavStackState<PhoneRoute> = perScope(() => createNavStack<PhoneRoute>([{ kind: 'tabs' }]));

/** The section showing on a phone, by its place in the bar. */
export const phoneSection = scoped(0);
/** Whether the conversation's drawer is up, over the sections under the stage. A project opens on it. */
export const chatOpen = scoped(true);
/** Whether the phone's full-screen text page is currently pushed on the navigation stack. */
export const phonePreviewOpen = () =>
  phoneStack()
    .routes()
    .some((r) => r.kind === 'preview');
/** The id of the section showing in the phone's bar. */
export const phoneSectionId = (): PhoneSectionId => PHONE_SECTIONS[phoneSection()] ?? 'library';
/** Shows a section by its id (`library`, `feedback`, `history`, `exports`, `settings`), or the conversation's drawer
 * (`chat`), and pops back to the root. */
export function showSection(id: string) {
  const stack = phoneStack();
  if (stack.routes().length > 1) stack.popToRoot();
  if (id === 'chat') return chatOpen.set(true);
  const k = PHONE_SECTIONS.indexOf(id as PhoneSectionId);
  if (k < 0) return;
  phoneSection.set(k);
  chatOpen.set(false);
}
/** Brings what the open tab shows into sight: the stage is always at the top, so the conversation's drawer goes down;
 * a text (`page`: a document, the tokens) is pushed to be read full screen. */
export function openPhonePreview(page = false) {
  chatOpen.set(false);
  const stack = phoneStack();
  if (!page || stack.routes().at(-1)?.kind === 'preview') return;
  stack.push({ kind: 'preview' });
}
/** Pops the full-screen preview off the phone's native navigation stack. */
export function closePhonePreview() {
  const stack = phoneStack();
  if (stack.routes().at(-1)?.kind === 'preview') stack.pop();
}
/** Pushes a Settings detail page onto the phone's native navigation stack. */
export function openPhoneSettingsPage(section: string) {
  const stack = phoneStack();
  const top = stack.routes().at(-1);
  if (top?.kind === 'settings' && top.section === section) return;
  stack.push({ kind: 'settings', section });
}
/** Pops the current Settings detail page off the phone's native navigation stack. */
export function closePhoneSettingsPage() {
  const stack = phoneStack();
  if (stack.routes().at(-1)?.kind === 'settings') stack.pop();
}
