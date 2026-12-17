// What a message of a feedback thread points at besides its words (its mentions, docs/decisions/feedback.md#note-skill),
// as chips under them: an element, a composition, an asset, a clip or a picture as a reply's mentions are drawn
// (reply-mentions.tsx: pressed, it opens what it names; gone, it is struck through and says so), and a skill as /name,
// opened as its text. Reference pictures show as pictures (feedback-panel.tsx Pictures), not as chips.
import { View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { skills } from '../store';
import { Chip } from '../ui/chip';
import { show } from './call-chips';
import { IMAGE } from './draft';
import { fileOf } from './media-of';
import { mentionOf } from './mention-refs';
import { MentionChip } from './reply-mentions';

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

export function NoteMentions(props: { keys?: readonly string[] }) {
  const keys = () => chipMentions(props.keys);
  return (
    <If when={keys().length}>
      <View class="flex-row flex-wrap gap-(--space-1)" testID="note-mentions">
        {keys().map((k) => {
          const at = k.indexOf(':');
          const kind = k.slice(0, at);
          const id = k.slice(at + 1);
          if (kind === 'skill') return <SkillChip name={id} />;
          const m = mentionOf({ kind, id });
          return m ? <MentionChip m={m} /> : null;
        })}
      </View>
    </If>
  );
}
