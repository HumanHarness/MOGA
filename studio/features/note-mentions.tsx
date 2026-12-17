// What a message of a feedback thread points at besides its words (its mentions, docs/decisions/feedback.md#note-skill),
// as chips under them: an element, a composition, an asset, a clip or a picture as a reply's mentions are drawn
// (reply-mentions.tsx: pressed, it opens what it names; gone, it is struck through and says so), and a skill as /name,
// opened as its text; resting on one shows what the agent reads (prompt-peek.tsx). Reference pictures show as pictures (feedback-panel.tsx Pictures), not as chips.
import { View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { Note, Quote } from '../api';
import { noteComposition, skills } from '../store';
import { Chip } from '../ui/chip';
import { show } from './call-chips';
import { IMAGE } from './draft';
import { fileOf } from './media-of';
import { mentionOf } from './mention-refs';
import { MentionChip } from './reply-mentions';
import { PromptPeek } from './prompt-peek';

/** A note as quoted to the agent: what it reads of the note, its references among it. */
export const noteQuote = (n: Pick<Note, 'id' | 'on'>): Extract<Quote, { kind: 'note' }> =>
  n.on ? { kind: 'note', composition: '', on: n.on, id: n.id } : { kind: 'note', composition: noteComposition(), id: n.id };

const picture = (k: string) => k.startsWith('media:') && IMAGE.test(fileOf(k.slice('media:'.length)));
/** The mentions drawn as chips: all but the pictures. */
export const chipMentions = (keys: readonly string[] = []) => keys.filter((k) => !picture(k));
/** The pictures among the mentions, each as where its file is now. */
export const pictureFiles = (keys: readonly string[] = []) => keys.filter(picture).map((k) => fileOf(k.slice('media:'.length)));

function SkillChip(props: { name: string }) {
  const gone = () => !skills().some((s) => s.name === props.name);
  return (
    <Chip
      size="inline"
      label={`/${props.name}`}
      icon="slash"
      gone={gone()}
      hint={gone() ? tr('call.element.gone', { name: props.name }) : tr('chat.mention.open', { name: props.name })}
      onPress={() => show({ kind: 'doc', name: `skill:${props.name}` })}
      testID={`note-mention-skill-${props.name}`}
    />
  );
}

/** A message's references as chips. Resting on one shows what the agent reads for them (prompt-peek.tsx): the note
 * itself as it is handed over, since an agent gets a note's references with the note, not each on its own. */
export function NoteMentions(props: { keys?: readonly string[]; note?: Pick<Note, 'id' | 'on'> }) {
  const keys = () => chipMentions(props.keys);
  return (
    <If when={keys().length}>
      <View class="flex-row flex-wrap gap-(--space-1)" testID="note-mentions">
        {keys().map((k) => {
          const at = k.indexOf(':');
          const kind = k.slice(0, at);
          const id = k.slice(at + 1);
          const m = kind === 'skill' ? null : mentionOf({ kind, id });
          const chip = kind === 'skill' ? <SkillChip name={id} /> : m ? <MentionChip m={m} /> : null;
          const q = props.note && noteQuote(props.note);
          return chip && q ? (
            <PromptPeek quote={q} composition={q.composition || undefined}>
              {chip}
            </PromptPeek>
          ) : (
            chip
          );
        })}
      </View>
    </If>
  );
}
