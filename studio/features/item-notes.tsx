// A picture or a text (a rule, a skill, a code file) has no play bar: under it, a row of its own holds what a video's
// row does, 批注 and 发送, and nothing else, so every tab feels the same (Vain, 2026-12-09). 批注 (C) opens the
// selection toolbar about the item whole (a box drawn on a picture first: that part); its comments are listed, opened
// and handed over from 发送, as a video's are. The pane holds the item, its card and the row. Split from preview.tsx.
import { View, type JSX } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Button, Hint } from '../ui/button';
import { keyLabel } from '../shortcuts';
import { commentOnFrame } from './start-words';
import { HandFeedback } from './hand-feedback';
import { SaidCard } from './playbar-ticks';
import { fileWaiting } from './preview-media';
import { marketOn } from './market-preview';
import { viewOnlyNow } from './read-only';
import { noteOn } from '../store';

/** 批注: feedback on what the tab shows, whole, at the playhead (or its moment); what is picked stays as it is. Its hint
 * names its key (C, or what the person set in Settings); as tall as play, and with no room for its word, its icon alone. */
function CommentButton(props: { words: boolean }) {
  return (
    <View tooltip={<Hint>{tr('preview.comment_frame_hint', { keys: keyLabel('comment') })}</Hint>} testID="comment-frame-hint">
      <Button split label={tr('common.comment')} icon="feedback-pin" wordless={!props.words} onPress={commentOnFrame} testID="comment-frame" />
    </View>
  );
}

/** What is said, and sending it, as one split button (M3's: two halves, 2 px apart) in the primary colour: 批注 writes a
 * comment, 发送 · n opens the ones kept and hands them to an agent. `comment`: false where there is nothing to write on. */
export function NoteButtons(props: { words: boolean; comment: boolean }) {
  return (
    <View class="flex-row items-center gap-(--space-1)" testID="note-buttons">
      <If when={props.comment}>
        <CommentButton words={props.words} />
      </If>
      <HandFeedback words={props.words} alone={!props.comment} />
    </View>
  );
}

/** A picture, a text or the tokens, with what was said about it: its card over it, 批注 and 发送 under. */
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

/** The row under a still item: 批注 and the batch to hand over, as a video's row starts. */
export function ItemNotes() {
  return (
    <View class="flex-row items-center gap-(--space-3) pl-(--space-7) pr-(--space-5) pb-(--space-3) pt-(--space-3)" testID="item-notes">
      <NoteButtons words comment />
    </View>
  );
}
