// The conversation's messages in a list that follows a reply while the person is at its end, and the fade the list
// shares with the empty conversation where it runs under the header and the floating composer.
import { cleanup, effect, Scroll, signal, untracked, View, type ScrollRef, type Signal } from 'nsh';
import { space } from '../ui/shape';
import { chat } from '../store';
import { bind } from '../scope';
import { Bubble, picked } from './chat-message';

/** How near the end (pt) still counts as at the end: a reply that grows while you are there keeps it in sight. */
const AT_END = 48;
/** How tall the fade is where the list comes out from under the header (Tobs' message panel). */
export const FADE = space('space-6');
/** How tall the fade is up from the pane's bottom edge, under the floating composer's lower part. */
const BOTTOM_FADE = space('space-10');

/** The mask of a list `h` tall, as Tobs' message panel's: a layer between the list and the composer floating over it,
 * fading the list out up from the pane's bottom edge (so the words still show past the composer's top and sides as
 * they scroll under it) and in under the header at the top. */
export const fade = (h: number) =>
  `linear-gradient(to bottom, transparent 0px, black ${Math.min(FADE, h / 5)}px, black ${Math.max(0, h - BOTTOM_FADE)}px, transparent ${h}px)`;

/** What the list and the composer floating over its end share: how far up from the pane's bottom the composer reaches,
 * and whether you have scrolled away from the end (回到底部 shows, and takes you back with `toEnd`). */
export type Pane = { overlay: Signal<number>; away: Signal<boolean>; toEnd: () => void };

/** The conversation, kept at its end while you are there: a reply streaming in scrolls along with it. Scroll up to
 * read back and it stays where you put it, with 回到底部 just above the composer to go back down (and follow again).
 * The list runs on under the composer, which floats over its end as Tobs' does: its last message stops above the
 * composer, and scrolled up the words pass behind it, fading out only toward the pane's bottom edge. */
export function Messages(props: { pane: Pane }) {
  let box: ScrollRef | undefined;
  const y = signal(0);
  const view = signal(0);
  const content = signal(0);
  const follow = signal(true);
  const end = () => Math.max(0, content() - view());
  const toEnd = () => {
    follow.set(true);
    box?.scrollTo({ y: end(), animated: false });
  };
  props.pane.toEnd = toEnd;
  effect(() => props.pane.away.set(!follow() && end() - y() >= AT_END));
  cleanup(() => props.pane.away.set(false));
  // another conversation opens at its end, and a message the person sends takes them there; nothing else does: the
  // conversation is set again for every piece of a reply streaming in, which must leave someone reading back alone
  let shown: string | undefined;
  let sent = 0;
  effect(() => {
    const c = chat();
    const mine = c?.messages.filter((m) => m.role === 'user').length ?? 0;
    if (c?.id !== shown || mine > sent) untracked(() => follow.set(true));
    shown = c?.id;
    sent = mine;
  });
  // while following, every change of size (a new message, a reply growing, the composer growing) goes to the end
  effect(() => {
    const to = end();
    if (untracked(follow) && view()) box?.scrollTo({ y: to, animated: false });
  });
  return (
    <Scroll
      class="flex-1"
      style={{ maskImage: fade(view()) }}
      testID="messages"
      ref={(r) => (box = r)}
      scrollEventThrottle={50}
      onScroll={bind((e) => {
        y.set(e.offset.y);
        follow.set(end() - e.offset.y < AT_END);
      })}
      onLayout={bind((e) => view.set(e.bounds.size.height))}
    >
      {/* one selectable view, as a web page: a drag selects words across messages (the Studio's other panels are an
          editor's and select nothing), copied with ⌘C/Ctrl+C or from a message's right-click menu */}
      <View
        selectable
        onSelectionChange={bind((e) => picked.set(e.text))}
        class="gap-(--space-5) px-(--space-5) pt-(--space-5)"
        style={{ paddingBottom: FADE + props.pane.overlay() }}
        onLayout={bind((e) => content.set(e.bounds.size.height))}
      >
        {/* a row per message, kept by its id: a reply streaming in redraws what changed in its own row, never the rest
            of the conversation, and what the person opened, picked or typed in a row stays */}
        <Each of={chat()?.messages ?? []} key={(m) => m.id}>
          {(m) => <Bubble m={m()} />}
        </Each>
      </View>
    </Scroll>
  );
}
