// A picture, a sound or a text (a rule, a skill, a code file) has no play bar to carry 批注 and its marks: under it, a
// row of its own holds them. 批注 (C) opens the selection toolbar about the item, whole (a sound: at where it is heard);
// each comment on it still waiting, or the one open, is a chip that opens its card (SaidCard), where its thread is
// answered and handled as on a composition's play bar. The pane holds the item, its card and the row. Split from preview.tsx.
import { Scroll, View, type JSX } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Button, Hint, IconButton } from '../ui/button';
import { Chip } from '../ui/chip';
import { keyLabel } from '../shortcuts';
import { commentOnPreviewed, noteFocused } from './feedback';
import { HandFeedback } from './hand-feedback';
import { openSaid } from './said-menu';
import { items } from './said';
import { SaidCard } from './playbar-ticks';
import { fileWaiting } from './preview-media';
import { marketOn } from './market-preview';
import { viewOnlyNow } from './read-only';
import { noteOn } from '../store';

/** The longest a chip's words run before they are cut with … (characters). */
const WORDS = 24;

/** 批注: feedback on what the tab shows, whole, at the playhead (or its moment); what is picked stays as it is. Its hint
 * names its key (C, or what the person set in Settings); as tall as play, and with no room for its word, its icon alone. */
export function CommentButton(props: { words: boolean }) {
  return (
    <View tooltip={<Hint>{tr('preview.comment_frame_hint', { keys: keyLabel('comment') })}</Hint>} testID="comment-frame-hint">
      <If
        when={props.words}
        else={<IconButton icon="message-square-plus" label={tr('common.comment')} variant="tonal" onPress={commentOnPreviewed} testID="comment-frame" />}
      >
        <Button label={tr('common.comment')} icon="message-square-plus" variant="tonal" onPress={commentOnPreviewed} testID="comment-frame" />
      </If>
    </View>
  );
}

/** A picture, a sound, a text or the tokens, with what was said about it: its card over it, the row of comments under. */
export function StillPane(props: { children: JSX.Element }) {
  return (
    <View class="flex-1">
      <View class="relative flex-1">
        {props.children}
        <SaidCard />
      </View>
      <If when={noteOn() && !fileWaiting() && !marketOn() && !viewOnlyNow()}>
        <ItemNotes />
      </If>
    </View>
  );
}

/** The row under a still item: 批注 and the batch to hand over at the left, then its comments, one chip each. */
export function ItemNotes() {
  const shown = () => items().filter((it) => it.open || noteFocused() === it.note?.id);
  return (
    <View class="flex-row items-center gap-(--space-3) pl-(--space-7) pr-(--space-5) pb-(--space-3) pt-(--space-3)" testID="item-notes">
      <CommentButton words />
      <HandFeedback />
      <Scroll horizontal class="min-w-0 flex-1" contentClass="flex-row items-center gap-(--space-2)" testID="item-notes-list">
        {shown().map((it) => (
          <Chip
            label={it.text.length > WORDS ? `${it.text.slice(0, WORDS)}…` : it.text}
            icon="message-square"
            size="md"
            selected={noteFocused() === it.note?.id}
            hint={it.text}
            onPress={() => (noteFocused() === it.note?.id ? noteFocused.set(null) : openSaid(it))}
            testID={`item-note-${it.note?.id ?? it.key}`}
          />
        ))}
      </Scroll>
    </View>
  );
}
