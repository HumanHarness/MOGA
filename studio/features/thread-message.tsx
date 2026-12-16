// One message of a feedback thread, laid out as a chat's (docs/decisions/feedback.md#thread-people): who said it in a
// column of its own (people.tsx), then their name and how long ago, their words, what they point at as chips
// (note-mentions.tsx) and the pictures they brought. An agent's words are Markdown with its <mention/>s drawn as chips
// in the line, as the chat draws its replies (reply-mentions.tsx), whether it answered from MOGA's own chat or over MCP.
import { computed, Scroll, Text, View, type JSX } from 'nsh';
import { fileUrl, type Note, type Who } from '../api';
import { Picture } from '../ui/surface';
import { IMAGE } from './draft';
import { ago } from './home-cards';
import { NoteMentions } from './note-mentions';
import { nameOf, WhoAvatar } from './people';
import { ReplyText } from './reply-mentions';

const WORDS = 'text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground';

/** The reference pictures among what a message points at (pasted or picked into its words, media:<path>). */
export function Pictures(props: { keys?: readonly string[]; testID?: string }) {
  const paths = computed(() => (props.keys ?? []).filter((k) => k.startsWith('media:') && IMAGE.test(k)).map((k) => k.slice(6)));
  return (
    <If when={paths().length}>
      <Scroll horizontal contentClass="flex-row gap-(--space-2)" testID={props.testID ?? 'thread-pictures'}>
        <Each of={paths()} key={(p) => p}>
          {(p) => (
            <View class="w-32 overflow-hidden rounded-(--radius) bg-surface-container-high" style={{ aspectRatio: 16 / 9 }} tooltip={p()}>
              <Picture src={fileUrl(p())} class="absolute inset-0 h-full w-full object-cover" testID="thread-picture" />
            </View>
          )}
        </Each>
      </Scroll>
    </If>
  );
}

export function ThreadMessage(props: {
  side: 'person' | 'agent';
  by?: Who;
  /** When it was said (ISO); none: the time is not known. */
  at?: string;
  text?: string;
  mentions?: readonly string[];
  /** The note it is in: resting on a reference shows what the agent reads of it. */
  note?: Pick<Note, 'id' | 'on'>;
  /** A line in place of words, for a message that only did something (fixed it, opened it again). */
  did?: string;
  /** What comes after the words: what the note is about, its tags, the change a fix made. */
  children?: JSX.Element;
  testID?: string;
}) {
  const when = () => (props.at ? ago(props.at) : '');
  return (
    <View class="flex-row gap-(--space-3)" testID={props.testID}>
      <WhoAvatar side={props.side} by={props.by} size={32} />
      <View class="min-w-0 flex-1 gap-(--space-1)">
        <View class="flex-row items-baseline gap-(--space-2)">
          <Text class="shrink truncate text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-foreground" testID="note-thread-who">
            {[nameOf(props.side, props.by), props.by?.device?.name].filter(Boolean).join(' · ')}
          </Text>
          <If when={when()}>
            <Text class="shrink-0 text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{when()}</Text>
          </If>
        </View>
        <If when={props.did}>
          <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{props.did}</Text>
        </If>
        <If when={props.text}>{props.side === 'agent' ? <ReplyText markdown={props.text!} class={WORDS} /> : <Text class={WORDS}>{props.text}</Text>}</If>
        <NoteMentions keys={props.mentions} note={props.note} />
        <Pictures keys={props.mentions} />
        {props.children}
      </View>
    </View>
  );
}
