// A note opened in its row of 反馈与历史: its thread, what changed for it, and the person's answer (fixed, not yet with
// why, or one more thing).
import { Scroll, Text, View } from 'nsh';
import { Button, SplitButton } from '../ui/button';
import { type Note } from '../api';
import { noteComposition, quote, send, shownNotes, versions } from '../store';
import { replyNote, reviewNote, settleNote } from '../notes';
import { showChat } from './hub-view';
import { showVersion } from './history';
import { Chip } from '../ui/chip';
import { FeedbackTags } from './feedback-tags';
import { noteFocused } from './feedback';
import { t as tr } from 'nsh/i18n';
import { here, scoped, scopedComputed, scopeEffect } from '../scope';
import { NoteField } from './note-field';
import { ThreadMessage } from './thread-message';
import { NoteFrames } from './note-frames';

/** A note still waiting for an answer. */
export const waiting = (n: Note) => n.status === 'open';

/** The note open now (反馈's thread, or its card over the frame). */
export const focusedNote = scopedComputed(() => shownNotes().find((n) => n.id === noteFocused()) ?? null);

const small = 'text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground';
type Reply = NonNullable<Note['thread']>[number];

/**
 * A picked note opened in its card over the frame (the card already says who, when and what): its tags, its thread, the
 * person's verdict on a fix, a follow-up. 反馈's panel lays the same pieces out as a thread of its own
 * (feedback-thread.tsx).
 */
export function NoteDetail() {
  return (
    <If when={focusedNote()}>
      <View class="gap-(--space-2)" testID="note-focus">
        <NoteFacts />
        {/* the thread: each fix with the change it made, each follow-up */}
        <If when={focusedNote()!.thread?.length}>
          <Scroll
            class="rounded-(--radius) bg-surface-container"
            style={{ maxHeight: 160 }}
            contentClass="gap-(--space-3) px-(--space-3) py-(--space-2)"
            testID="note-thread"
          >
            {(focusedNote()!.thread ?? []).map((r) => (
              <ReplyRow r={r} note={focusedNote()} />
            ))}
          </Scroll>
        </If>
        <NoteActions />
        <NoteFollow />
      </View>
    </If>
  );
}

/** What is known of the opened note besides its words: the frame it was written on, its tags, how many changes moved it, how it was closed. */
export function NoteFacts(props: { note?: Note | null }) {
  const n = () => (props.note === undefined ? focusedNote() : props.note);
  return (
    <If when={n()}>
      <View class="gap-(--space-2)">
        <NoteFrames note={n()!} />
        <FeedbackTags note={n()!} />
        <If when={n()!.changed}>
          <Text class={small} testID="note-changed">
            {tr('timeline.note_changed', { n: n()!.changed! })}
          </Text>
        </If>
        <If when={n()!.resolution && !n()!.thread?.length}>
          <Text class={small}>{tr('timeline.resolution', { text: n()!.resolution! })}</Text>
        </If>
      </View>
    </If>
  );
}

/** One message of a note's thread: who said it (an agent's program, or a person) and when, what they said or did to
 * the note, what they point at, and the change a fix made. */
export function ReplyRow(props: { r: Reply; note?: Note | null }) {
  const r = () => props.r;
  // what it did to the note, when it did more than speak: fixed, opened again, accepted
  const did = () =>
    r().status && !r().text ? (r().closeReason === 'not_planned' ? tr('feedback.not_planned') : tr(`timeline.thread_${r().status!}`)) : undefined;
  return (
    <ThreadMessage
      side={r().author}
      by={r().by}
      at={r().at}
      text={r().text}
      mentions={r().mentions}
      note={props.note ?? undefined}
      did={did()}
      testID="note-reply"
    >
      <If when={r().commit}>
        <View class="flex-row">
          <Chip
            label={tr('timeline.see_change', { what: versions().find((c) => c.id === r().commit)?.message ?? tr('timeline.this_change') })}
            icon="git-compare"
            onPress={() => showVersion(r().commit!)}
            testID={`note-change-${r().commit}`}
          />
        </View>
      </If>
    </ThreadMessage>
  );
}

/** What the person does with the opened note: their verdict on a fix (好了 settles it and keeps the fix, 还不行 opens
 * it again with what is still wrong), or, on their own feedback, say it is handled or not planned; once settled, take
 * that back. */
export function NoteActions(props: { note?: Note | null; settle?: boolean }) {
  const n = () => (props.note === undefined ? focusedNote() : props.note);
  const settle = () => props.settle !== false;
  return (
    <If when={n()}>
      <View class="gap-(--space-2)">
        <If when={n()!.review === 'waiting' && !following()}>
          <View class="flex-row flex-wrap items-center justify-end gap-(--space-2)" testID="review-verdict">
            <NotPlanned id={n()!.id} />
            <Button
              label={tr('timeline.fixed')}
              icon="check"
              variant="tonal"
              size="sm"
              onPress={() => reviewNote(n()!.id, 'accepted')}
              testID="review-accept"
            />
            <Button label={tr('timeline.not_yet')} icon="x" variant="tonal" size="sm" onPress={() => following.set(true)} testID="review-reject" />
          </View>
        </If>
        <If when={n()!.review === 'accepted'}>
          <Text class={`tabular-nums ${small}`} testID="review-accepted">
            {n()!.keep?.length ? tr('timeline.accepted_kept', { n: n()!.keep!.length }) : tr('timeline.accepted')}
          </Text>
        </If>
        <If when={settle() && n()!.status === 'open' && n()!.review !== 'waiting'}>
          <View class="flex-row justify-end">
            <Settle id={n()!.id} open ids={{ resolve: 'resolve-note', notPlanned: 'not-planned-note', reopen: 'reopen-note' }} />
          </View>
        </If>
        {/* settled (好了, or 标记已解决): the field is gone until it is opened again */}
        <If when={settle() && n()!.status === 'resolved' && n()!.review !== 'waiting'}>
          <View class="flex-row items-center justify-between">
            <Text class={small} testID="feedback-closed">
              {tr(n()!.closeReason === 'not_planned' ? 'feedback.not_planned' : 'feedback.state_resolved')}
            </Text>
            <Settle id={n()!.id} open={false} ids={{ resolve: 'resolve-note', notPlanned: 'not-planned-note', reopen: 'reopen-note' }} />
          </View>
        </If>
      </View>
    </If>
  );
}

/** Settling a piece in one press, in its row and in its thread alike: an M3 split button of icons, 标记为解决 and, on
 * its other half, 暂不处理 (more ways to close it would go to a ⋯ menu there); once settled, 重新打开 alone. */
export function Settle(props: { id: string; open: boolean; ids: { resolve: string; notPlanned: string; reopen: string } }) {
  return (
    <SplitButton
      items={
        props.open
          ? [
              { icon: 'check', label: tr('comments.resolve'), tone: 'tonal', onPress: () => void settleNote(props.id, 'resolved'), testID: props.ids.resolve },
              {
                icon: 'minus',
                label: tr('feedback.not_planned'),
                tone: 'tonal',
                onPress: () => void settleNote(props.id, 'resolved', 'not_planned'),
                testID: props.ids.notPlanned,
              },
            ]
          : [
              {
                icon: 'rotate-ccw-clock',
                label: tr('comments.reopen'),
                tone: 'tonal',
                onPress: () => void settleNote(props.id, 'open'),
                testID: props.ids.reopen,
              },
            ]
      }
    />
  );
}

function NotPlanned(props: { id: string }) {
  return (
    <Button
      label={tr('feedback.not_planned')}
      variant="text"
      size="sm"
      onPress={() => void settleNote(props.id, 'resolved', 'not_planned')}
      testID="not-planned-note"
    />
  );
}

/** The follow-up on the opened note, while it is open or a fix is said to be still wrong: the same field a new note is
 * written in (note-field.tsx), so it names, picks a skill and brings a picture the same way; and, not sure how to
 * say what is wrong, a few ways for the agent to try. */
export function NoteFollow(props: { note?: Note | null }) {
  const n = () => (props.note === undefined ? focusedNote() : props.note);
  return (
    <If when={n() && (following() || n()!.status === 'open')}>
      <View class="gap-(--space-1)">
        {/* a field of its own for each note, and again after each ask for ways to try: it starts empty */}
        <Each of={[`${n()!.id}#${asked()}`]} key={(k) => k}>
          {() => (
            <NoteField
              placeholder={following() ? tr('timeline.still_wrong_placeholder') : tr('timeline.follow_up_placeholder')}
              sendLabel={tr('common.send')}
              text={followUp}
              onSend={(text, mentions) => follow(n(), text, mentions)}
              testID="note-follow"
            />
          )}
        </Each>
        <If when={following()}>
          <View class="flex-row flex-wrap items-center gap-(--space-2)">
            <Button label={tr('timeline.ask_options')} icon="sparkles" variant="text" size="sm" onPress={() => void askOptions(n())} testID="ask-options" />
          </View>
        </If>
      </View>
    </If>
  );
}

// ---- following up on a note: not fixed yet (with why), or one more thing
const following = scoped(false);
const followUp = scoped('');
/** Counts the asks for ways to try, each of which empties the field. */
const asked = scoped(0);
/** The piece opened in its row of 反馈's list (feedback-panel.tsx), its latest messages and a field under it. */
export const noteExpanded = scoped<string | null>(null);
scopeEffect(() => {
  noteFocused();
  noteExpanded();
  following.set(false);
  followUp.set('');
});
/** Not fixed, and the person cannot say how: the agent tries a few different ways for them to compare. */
async function askOptions(n: Note | null) {
  if (!n) return;
  const said = followUp().trim();
  const w = here();
  await reviewNote(n.id, 'not_fixed', said || tr('timeline.not_fixed_unsure'));
  await w.run(() => {
    following.set(false);
    followUp.set('');
    asked.set(asked() + 1);
    quote(n.on ? { kind: 'note', composition: '', on: n.on, id: n.id } : { kind: 'note', composition: noteComposition(), id: n.id });
    showChat();
    return send(said ? tr('timeline.options_prompt_said', { said }) : tr('timeline.options_prompt'));
  });
}
async function follow(n: Note | null, text: string, mentions: string[]): Promise<boolean> {
  if (!n || !text) return false;
  const w = here();
  if (following() || n.review === 'waiting') await reviewNote(n.id, 'not_fixed', text, mentions);
  else await replyNote(n.id, text, mentions);
  w.run(() => following.set(false));
  return true;
}
