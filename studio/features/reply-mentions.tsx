// A reply's mentions as chips in its text: what the agent changed or means (a version of the history, a composition,
// an element, an asset, a clip or picture, a reference video, a conversation), each in its kind's icon and colour as
// the chips under a tool call are (call-chips.tsx). Pressed, a version opens before and after in compare mode, an
// element is picked in its composition's tab, the rest open in a tab or the conversation. What is gone is a muted chip
// that cannot be pressed. Read in mention-refs.ts.
import { context, signal, Text, untracked, View, type JSX } from 'nsh';
import { TextView, type MarkdownExtension, type TextViewCustomNode } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { chats, media, openChat, versions } from '../store';
import { mediaOf } from './media-of';
import { showChat } from './hub-view';
import { Chip } from '../ui/chip';
import { KIND_ICON } from './assets-library';
import { elementChip, itemChip, show, type Shown } from './call-chips';
import { ask } from './element-types';
import { commitTitle, shownIn } from './history';
import { openCompare } from './review';
import { branchCitation, changeOf, mentionOf, type Mention } from './mention-refs';
import type { comparisonsOf } from './call-touches';

export const ReplyComparisons = context<() => ReturnType<typeof comparisonsOf>>(() => []);

/** The width of the reply's lines, which a mention chip is never wider than. */
const LineWidth = context<(() => number) | null>(null);

/** The syntax a reply's Markdown reads as mentions: <mention kind="…" id="…"/>. */
export const MENTIONS: MarkdownExtension[] = [{ name: 'mention', tag: 'mention' }];

type Look = Pick<Shown, 'name' | 'icon' | 'look' | 'gone' | 'open'>;
type Drawn = Look & { hint: string };

/** A version, or a run of them: its title as the history says it, opened before and after. */
function commitChip(m: Extract<Mention, { kind: 'commit' }>): Drawn {
  const all = versions();
  const last = all.find((c) => c.id === m.last);
  const first = all.find((c) => c.id === m.first);
  const change = changeOf(m, all);
  const more = first && last ? Math.abs(all.indexOf(first) - all.indexOf(last)) : 0;
  const title = last ? commitTitle(last) : m.last;
  const name = more ? tr('chat.mention.changes', { title, n: more }) : title;
  return {
    name,
    icon: 'git-compare',
    gone: !change,
    hint: change ? tr('chat.mention.compare', { name }) : tr('call.element.gone', { name }),
    open: () => change && last && openCompare({ from: change.from, to: change.to, title: name, composition: shownIn(last) }),
  };
}

function drawn(m: Mention): Drawn {
  const opened = (x: Look): Drawn => ({ ...x, hint: x.gone ? tr('call.element.gone', { name: x.name }) : tr('chat.mention.open', { name: x.name }) });
  switch (m.kind) {
    case 'commit':
      return commitChip(m);
    case 'element':
      return opened(elementChip({ composition: m.composition, id: m.id, kind: 'read' }));
    case 'composition':
    case 'asset':
    case 'reference':
      return opened(itemChip({ kind: m.kind, name: m.id, change: 'read' }));
    case 'media': {
      // a picture or a sound under media/, named as the person's own @ names it (its id; before ids, its path) or by its name
      const it = mediaOf(m.id) ?? media().find((x) => x.name === m.id || x.path === `media/${m.id}`);
      return opened({
        name: it?.name ?? m.id.replace(/^.*\//, ''),
        icon: it?.kind === 'audio' ? 'audio-lines' : KIND_ICON.media,
        gone: !it,
        open: () => it && show({ kind: 'media', name: it.path }),
      });
    }
    case 'chat': {
      const c = chats().find((x) => x.id === m.id);
      return opened({
        name: c?.title || m.id,
        icon: 'message-square',
        gone: !c,
        open: () => {
          showChat();
          void openChat(m.id);
        },
      });
    }
  }
}

/** One mention of a reply, as a chip in its line. */
export function MentionChip(props: { m: Mention }): JSX.Element {
  // an element's name and kind come from its composition, read once per version of the project
  if (props.m.kind === 'element') {
    const c = props.m.composition;
    untracked(() => ask(c));
  }
  const x = () => drawn(props.m);
  const line = LineWidth();
  // the text lays a chip out whole: one that does not fit the rest of a line goes to the next, its label on one line in
  // full; only a label longer than a whole line ends in … (its hint has it all)
  return (
    <View class="min-w-0" style={{ maxWidth: line?.() || 224 }}>
      <Chip
        size="inline"
        label={x().name}
        icon={x().icon}
        look={x().look}
        gone={x().gone}
        hint={x().hint}
        onPress={() => x().open()}
        testID={`reply-mention-${props.m.kind}`}
      />
    </View>
  );
}

/** Draws a reply's custom Markdown nodes: a mention as a chip, one the Studio cannot open as its words. */
export function renderMention(node: TextViewCustomNode): JSX.Element {
  const m = node.name === 'mention' ? mentionOf(node.attributes) : null;
  // Some saved replies cite branch heads as commits. Their comparison chip already opens those versions.
  if (m?.kind === 'commit' && branchCitation(node.attributes?.id?.trim() ?? '', ReplyComparisons()(), versions())) return <Text>{node.text ?? ''}</Text>;
  return m ? <MentionChip m={m} /> : <Text>{node.text ?? ''}</Text>;
}

/** A reply's Markdown with its mentions as chips, each no wider than the reply's lines. */
export function ReplyText(props: Omit<Parameters<typeof TextView>[0], 'extensions' | 'renderCustom'>): JSX.Element {
  const width = signal(0);
  return (
    <View onLayout={(e) => width.set(e.bounds.size.width)}>
      <LineWidth.Provider value={width}>
        <TextView {...props} extensions={MENTIONS} renderCustom={renderMention} />
      </LineWidth.Provider>
    </View>
  );
}
