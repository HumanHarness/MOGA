// A note opened in its row of 反馈与历史: its thread, what changed for it, and the person's answer (fixed, not yet with
// why, or one more thing).
import { Scroll, Text, View } from 'nsh';
import { Button } from '../ui/button';
import { Icon } from '../ui/icon';
import { type Note, type Who } from '../api';
import { account } from './account';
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

/** Who wrote a reply, as the thread names them: the agent's program, or the person (我 when it is the one signed in
 * here, else their name), and the device it was written on. */
export function whoSays(side: 'person' | 'agent', by?: Who): string {
  const name = side === 'agent' ? (by?.client ?? 'Agent') : by?.user && by.user.id !== account()?.id ? by.user.name : tr('history.me');
  return [name, by?.device?.name].filter(Boolean).join(' · ');
}

/** A note still waiting for an answer. */
export const waiting = (n: Note) => n.status === 'open';

const note = scopedComputed(() => shownNotes().find((n) => n.id === noteFocused()) ?? null);

/**
 * A picked note opened in its row of the feedback panel (the row already says who, when and what): its thread, the
 * person's verdict on a fix, a follow-up (`follow` false: the panel keeps that at its foot, NoteFollow).
 */
export function NoteDetail(props: { follow?: boolean } = {}) {
  const small = 'text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground';
  return (
    <If when={note()}>
      <View class="gap-(--space-2)" testID="note-focus">
        <FeedbackTags note={note()!} />
        <If when={note()!.changed}>
          <Text class={small} testID="note-changed">
            {tr('timeline.note_changed', { n: note()!.changed! })}
          </Text>
        </If>
        <If when={note()!.resolution && !note()!.thread?.length}>
          <Text class={small}>{tr('timeline.resolution', { text: note()!.resolution! })}</Text>
        </If>
        {/* the thread: each fix with the change it made, each follow-up */}
        <If when={note()!.thread?.length}>
          <Scroll
            class="rounded-(--radius) bg-surface-container"
            style={{ maxHeight: 64 }}
            contentClass="gap-(--space-2) px-(--space-3) py-(--space-2)"
            testID="note-thread"
          >
            {(note()!.thread ?? []).map((r) => (
              <View class="gap-(--space-1)">
                <View class="flex-row items-center gap-(--space-2)">
                  <Icon name={r.author === 'agent' ? 'bot' : 'user'} size={16} tone="muted-foreground" />
                  <Text class={`flex-1 ${small}`} testID="note-thread-who">
                    {whoSays(r.author, r.by)}
                  </Text>
                </View>
                {/* what it did to the note, when it did more than speak: fixed, opened again, accepted */}
                <If when={r.status && !r.text}>
                  <Text class={small}>{r.closeReason === 'not_planned' ? tr('feedback.not_planned') : tr(`timeline.thread_${r.status!}`)}</Text>
                </If>
                <If when={r.text}>
                  <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-foreground">{r.text}</Text>
                </If>
                {r.commit ? (
                  <Chip
                    label={tr('timeline.see_change', { what: versions().find((c) => c.id === r.commit)?.message ?? tr('timeline.this_change') })}
                    icon="git-compare"
                    onPress={() => showVersion(r.commit!)}
                    testID={`note-change-${r.commit}`}
                  />
                ) : null}
              </View>
            ))}
          </Scroll>
        </If>
        {/* the person's verdict on a fix, or close as not planned (the agent's reply above says it fixed it): 好了 settles
            the note and keeps the fix, 还不行 opens it again with what is still wrong */}
        <If when={note()!.review === 'waiting' && !following()}>
          <View class="flex-row flex-wrap items-center justify-end gap-(--space-2)" testID="review-verdict">
            <NotPlanned id={note()!.id} />
            <Button
              label={tr('timeline.fixed')}
              icon="check"
              variant="tonal"
              size="sm"
              onPress={() => reviewNote(note()!.id, 'accepted')}
              testID="review-accept"
            />
            <Button label={tr('timeline.not_yet')} icon="x" variant="tonal" size="sm" onPress={() => following.set(true)} testID="review-reject" />
          </View>
        </If>
        <If when={note()!.review === 'accepted'}>
          <Text class={`tabular-nums ${small}`} testID="review-accepted">
            {note()!.keep?.length ? tr('timeline.accepted_kept', { n: note()!.keep!.length }) : tr('timeline.accepted')}
          </Text>
        </If>
        <If when={props.follow !== false}>
          <NoteFollow />
        </If>
        {/* a person's own feedback: they say when it is handled, and can take that back. A fix waiting for their look
            is handled by 好了 */}
        <If when={note()!.status === 'open' && note()!.review !== 'waiting'}>
          <View class="flex-row flex-wrap justify-end gap-(--space-2)">
            <NotPlanned id={note()!.id} />
            <Button
              label={tr('comments.resolve')}
              icon="check-check"
              variant="text"
              size="sm"
              onPress={() => void settleNote(note()!.id, 'resolved')}
              testID="resolve-note"
            />
          </View>
        </If>
        {/* settled by the person (好了, or 标记已解决): they can take that back. A fix still waiting for their verdict
            offers 还不行 instead */}
        <If when={note()!.status === 'resolved' && note()!.review !== 'waiting'}>
          <View class="flex-row items-center justify-between">
            <Text class={small} testID="feedback-closed">
              {tr(note()!.closeReason === 'not_planned' ? 'feedback.not_planned' : 'feedback.state_resolved')}
            </Text>
            <Button
              label={tr('comments.reopen')}
              icon="rotate-ccw-clock"
              variant="text"
              size="sm"
              onPress={() => void settleNote(note()!.id, 'open')}
              testID="reopen-note"
            />
          </View>
        </If>
      </View>
    </If>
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
export function NoteFollow() {
  return (
    <If when={note() && (following() || note()!.status === 'open')}>
      <View class="gap-(--space-1)">
        {/* a field of its own for each note, and again after each ask for ways to try: it starts empty */}
        <Each of={[`${note()!.id}#${asked()}`]} key={(k) => k}>
          {() => (
            <NoteField
              placeholder={following() ? tr('timeline.still_wrong_placeholder') : tr('timeline.follow_up_placeholder')}
              sendLabel={tr('common.send')}
              text={followUp}
              onSend={(text, mentions) => follow(note(), text, mentions)}
              testID="note-follow"
            />
          )}
        </Each>
        <If when={following()}>
          <View class="flex-row flex-wrap items-center gap-(--space-2)">
            <Button label={tr('timeline.ask_options')} icon="sparkles" variant="text" size="sm" onPress={() => void askOptions(note())} testID="ask-options" />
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
scopeEffect(() => {
  noteFocused();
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
