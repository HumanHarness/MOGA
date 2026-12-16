// What the agent reads for a chip of a message: resting on a quote or an @-mention (a moment or a stretch, a note, an
// asset, the open tab) opens a card with the exact words chat_send puts in the prompt for it (prompt_preview), so a
// person sees that a stretch brings each element's part of it, or that a note brings its trail, before sending.
import { Scroll, signal, Text, View, type JSX } from 'nsh';
import { HoverCard, type Placement } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { rpc, type Quote, type Ref } from '../api';
import { here } from '../scope';

/** How long the pointer rests on a chip before its card opens (longer than a hint: the card is large), and how long
 * the card stays after the pointer leaves, so it can move onto the card to scroll it. */
const OPEN_MS = 600;
const CLOSE_MS = 200;

/** One quote or mention, and where it is asked from: the conversation it goes to, or with none yet the composition
 * it is about (a feedback box). */
export type Peeked = ({ quote: Quote } | { mention: Ref }) & { chat?: string; composition?: string };

/** Wraps a chip: resting on it opens what the agent reads for it, asked for each time it opens (it says what the
 * project holds now, which an edit since may have changed). */
export function PromptPeek(props: Peeked & { placement?: Placement; off?: boolean; children: JSX.Element }) {
  const words = signal<string | undefined>(undefined);
  const failed = signal(false);
  const w = here();
  const load = () => {
    failed.set(false);
    rpc(
      'prompt_preview',
      {
        ...(props.chat ? { chat: props.chat } : props.composition ? { composition: props.composition } : {}),
        ...('quote' in props ? { quotes: [props.quote] } : { refs: [props.mention] }),
      },
      w,
    )
      .then((r) => words.set((r.quotes[0] ?? r.refs[0] ?? '').trim()))
      .catch(() => failed.set(true));
  };
  return (
    <HoverCard
      open={props.off ? false : undefined}
      openDelay={OPEN_MS}
      closeDelay={CLOSE_MS}
      placement={props.placement ?? 'top'}
      offset={8}
      onOpenChange={(e) => e.open && load()}
      popupClass="w-96 gap-(--space-2) rounded-(--radius-lg) bg-surface-container-highest p-(--space-3) shadow-lg"
      trigger={<View class="max-w-full min-w-0">{props.children}</View>}
    >
      <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground">{tr('chat.agent_reads')}</Text>
      <Scroll class="max-h-80 rounded-(--radius-sm) bg-surface-container-lowest" testID="prompt-peek">
        <Text class="p-(--space-2) font-mono text-(length:--type-body-small) leading-(--type-body-small-line) text-foreground">
          {failed() ? tr('chat.agent_reads_failed') : (words() ?? tr('common.loading'))}
        </Text>
      </Scroll>
    </HoverCard>
  );
}
