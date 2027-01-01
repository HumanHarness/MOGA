// The batch of notes, by 批注 under the play bar (docs/decisions/studio.md#feedback-batch). Every note the person keeps
// waits in it, unseen by any agent, the way a review's comments wait until it is sent. 发送 · n opens the list: the
// notes still kept, each sent on its own or deleted, and the ones already handed with whether an agent has read them.
// Two buttons send it, each to its own: the built-in agent (with the chat on the rail; its notes go into the chat's
// composer as quotes, and no agent outside MOGA sees them), and agents outside MOGA (MCP, the CLI): one waiting in
// wait_feedback gets them at once, a green dot on the button saying one waits; with none waiting they wait in the inbox.
import { cleanup, Scroll, signal, Text, View } from 'nsh';
import { Popover } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Button, Hint, IconButton } from '../ui/button';
import { Segmented } from '../ui/tabs';
import { ListRow } from '../ui/list';
import type { RpcInput, RpcResults } from '../../core/operation-rpc.ts';
import { here, scoped, type Win } from '../scope';
import { rpc, type Note } from '../api';
import { noteAt, noteComposition, quote, refresh, shownNotes, tellError, timeline, timelineComposition } from '../store';
import { onRail } from '../panels';
import { span } from './draft';
import { agentMode } from './agent-mode';
import { copy } from './copy';
import { handOpen } from './hand-open';
import { spot } from '../ui/spot';
import { errorWords } from './error-words';
import { keptFirst, noteFocused, seek } from './feedback';

/** The person's notes and marks on what is in front: kept for the batch, or handed and still open, a fix waiting for
 * their look among them. */
const mine = () => shownNotes().filter((n) => (n.by?.kind ?? n.author) === 'person');
const kept = () => mine().filter((n) => n.held);
/** The one just handed first. */
const handed = () =>
  mine()
    .filter((n) => !n.held && (n.status === 'open' || n.review === 'waiting'))
    .reverse();
/** How many notes wait in the batch on the composition in front. */
export const held = () => kept().length;

/** Who listens now (feedback_state): agents waiting in wait_feedback, and the handed notes one has read. */
const state = scoped<RpcResults['feedback_state']>({ waiting: [], read: [] });
async function look(w: Win) {
  const at = w.run(noteAt);
  if (!at) return;
  const s = await rpc('feedback_state', at, w).catch(() => null);
  if (s) state.of(w).set(s);
}

type To = NonNullable<RpcInput<'hand_feedback'>['to']>;
const waiting = () => state().waiting.length > 0;
// the built-in agent's button, for a person who works with it (agent-access.tsx) and keeps 反馈 on the rail
const chatOn = () => onRail('chat') && agentMode() === 'builtin';
/** The waiting agent's program, as it named itself (Claude Code, Cursor), else Agent. */
const waiter = () => state().waiting.find((w) => w.client)?.client ?? 'Agent';

/** Handed to an agent of the person's own that has not looked and is not waiting: the person has to tell it. */
const untold = () => !waiting() && handed().some((n) => !n.toChat && n.status === 'open' && !state().read.includes(n.id));

/** Hands notes on this composition over (all kept, or `ids`): to agents outside MOGA (one waiting gets them at once),
 * or to the built-in agent, as quotes in its composer. */
export async function handFeedback(to: To, ids?: string[]) {
  const w = here();
  const at = noteAt() ?? { composition: timelineComposition() };
  const r = await rpc('hand_feedback', { ...at, to, ...(ids ? { ids } : {}) }, w);
  await w.run(async () => {
    if (to === 'chat')
      for (const id of r.ids) quote('on' in at ? { kind: 'note', composition: '', on: at.on, id } : { kind: 'note', composition: at.composition, id });
    await refresh();
  });
  void look(w);
  return r.handed;
}
/** Rewords a kept note in place (no agent has seen it): its words, and what they @-mention. */
export async function editKept(id: string, text: string, mentions: string[]) {
  const w = here();
  await rpc('edit_held_note', { id, text, mentions }, w);
  await w.run(refresh);
}
export async function dropKept(id: string) {
  const w = here();
  await rpc('remove_example', { id }, w);
  await w.run(refresh);
}

/** One note in the list: its words, where and when (a press goes there), whether an agent read it, and what to do with it. */
function Row(props: { n: () => Note; index: number; count: number; editing?: string | null; onEdit?: (n: Note) => void; onGone?: (ids: string[]) => void }) {
  const n = props.n;
  // its keyed row is this note's for as long as it is shown
  const { id } = n();
  const read = () => state().read.includes(id);
  const said = () => {
    if (n().held) return '';
    if (n().review === 'waiting') return ` · ${tr('feedback.fixed_look')}`;
    return ` · ${n().toChat ? tr('feedback.to_chat') : tr('feedback.outside')} ${read() ? tr('feedback.agent_read') : tr('feedback.agent_unread')}`;
  };
  /** A composition, a video or a sound has a clock; a picture or a text has none. */
  const timed = () => !!noteComposition() || !!timeline();
  return (
    <ListRow
      index={props.index}
      count={props.count}
      icon="feedback-pin"
      headline={n().text}
      // a press goes to its moment, on what has a clock, and opens it over the picture (its circled part drawn again)
      supporting={`${n().layer ?? n().track ?? n().on?.slice(n().on!.indexOf(':') + 1) ?? noteComposition()}${timed() ? ` · ${span(n().placed?.t ?? n().t, n().placed ? n().placed!.to : n().to)}` : ''}${said()}`}
      onPress={() => {
        if (timed()) seek(n().placed?.t ?? n().t);
        noteFocused.set(id);
      }}
      trailing={
        <>
          <If when={n().held}>
            <If when={props.onEdit}>
              <IconButton
                icon="pencil-line"
                label={tr('hub.edit_note')}
                size="sm"
                selected={props.editing === id}
                onPress={() => props.onEdit!(n())}
                testID={`batch-edit-${id}`}
              />
            </If>
            <If when={chatOn()}>
              <IconButton
                icon="agent-spark"
                label={tr('feedback.send_one_chat')}
                size="sm"
                onPress={() => {
                  props.onGone?.([id]);
                  void handFeedback('chat', [id]);
                }}
                testID={`batch-chat-${id}`}
              />
            </If>
            <IconButton
              icon="plug"
              label={tr('feedback.send_one')}
              size="sm"
              onPress={() => {
                props.onGone?.([id]);
                void handFeedback('agents', [id]);
              }}
              testID={`batch-send-${id}`}
            />
          </If>
          <IconButton
            icon="trash"
            label={tr('feedback.delete_note')}
            size="sm"
            onPress={() => {
              props.onGone?.([id]);
              void dropKept(id);
            }}
            testID={`batch-delete-${id}`}
          />
        </>
      }
      testID={`batch-row-${id}`}
    />
  );
}

/** Who listens is looked at every few seconds while a view of the batch shows: it changes with no file of the
 * composition changing. */
export function watchListeners() {
  const w = here();
  void look(w);
  const timer = setInterval(() => void look(w), 4000);
  cleanup(() => clearInterval(timer));
  cleanup(() => state.of(w).set({ waiting: [], read: [] }));
}
/** An agent of the person's own waits in wait_feedback. */
export const agentWaiting = waiting;
/** The waiting agent's program, as it named itself. */
export const agentWaiter = waiter;

/** The batch: the notes kept (each sent alone or deleted) or the ones handed, and the buttons that hand all that is
 * kept, each to its own agent. In the popup by 批注 under the play bar and at the foot of 反馈's 批注 side. `start`:
 * which list shows first; `done`: a hand was pressed. */
export function Batch(props: {
  start?: 'kept' | 'handed';
  done?: () => void;
  /** A kept note's words go back into a field to be reworded (反馈's foot); `editing` is the one there now. */
  onEdit?: (n: Note) => void;
  /** Kept notes that are leaving the batch now (handed or deleted), so a field rewording one lets go of it. */
  onGone?: (ids: string[]) => void;
  editing?: string | null;
  testID?: string;
  class?: string;
  style?: Record<string, number>;
}) {
  const tab = signal<'kept' | 'handed'>(props.start ?? (held() ? 'kept' : 'handed'));
  const shown = () => (held() ? tab() : 'handed');
  const nudge = () => tr('feedback.nudge_words');
  const rows = () => (shown() === 'kept' ? kept() : handed());
  const hand = (to: To) => {
    props.onGone?.(kept().map((n) => n.id));
    // closed as it is pressed: closed once answered, it would take away a list opened again meanwhile. With no agent of
    // the person's own waiting it stays, on what was handed, to say what to tell it
    if (to === 'chat' || waiting()) props.done?.();
    else tab.set('handed');
    const w = here();
    void handFeedback(to).catch((e) => w.run(() => tellError(errorWords(e), e)));
  };
  return (
    <View class={props.class ?? 'gap-(--space-2)'} style={props.style} testID={props.testID}>
      <Segmented
        value={shown()}
        items={[
          ...(held() ? [{ value: 'kept' as const, label: tr('feedback.kept', { n: held() }) }] : []),
          { value: 'handed' as const, label: tr('feedback.handed', { n: handed().length }) },
        ]}
        onChange={(v) => tab.set(v)}
        testID="batch-tab"
      />
      <Scroll class="shrink" contentClass="gap-(--space-1)" testID="batch-list">
        <If when={rows().length} else={<Text class="p-(--space-5) text-center text-muted-foreground">{tr('feedback.none_handed')}</Text>}>
          {/* keyed: the notes are read again whenever one changes (its frame kept, an agent reading it), and a row made
              anew then would lose a press on it (#2764) */}
          <Each of={rows()} key={(n: Note) => n.id}>
            {(n: () => Note, i: () => number) => (
              <Row n={n} index={i()} count={rows().length} editing={props.editing} onEdit={props.onEdit} onGone={props.onGone} />
            )}
          </Each>
        </If>
      </Scroll>
      <If when={shown() === 'handed' && untold()}>
        <View class="gap-(--space-2) rounded-(--radius) bg-secondary-container p-(--space-4)" ref={spot('batch-nudge')} testID="batch-nudge">
          <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-on-secondary-container">{tr('feedback.nudge')}</Text>
          <View class="flex-row items-center gap-(--space-3)">
            <Text class="select-text min-w-0 flex-1 text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-on-secondary-container">
              {nudge()}
            </Text>
            <Button
              label={tr('feedback.nudge_copy')}
              icon="copy"
              variant="tonal"
              size="sm"
              onPress={() => void copy(nudge(), nudge())}
              testID="batch-nudge-copy"
            />
          </View>
        </View>
      </If>
      <If when={shown() === 'kept' && held()}>
        <Text class="px-(--space-2) text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID="batch-who">
          {waiting() ? tr('feedback.waiting_hint', { who: waiter() }) : tr(chatOn() ? 'feedback.who_both' : 'feedback.who_outside')}
        </Text>
        <View class="flex-row flex-wrap items-center justify-end gap-(--space-2) pt-(--space-1)">
          {/* The built-in agent, for a person who works with it and has its conversation on the rail; what each does is
              on its hint */}
          <If when={chatOn()}>
            <View tooltip={<Hint>{tr('feedback.chat_hint')}</Hint>}>
              <Button label={tr('feedback.to_chat')} icon="agent-spark" variant="tonal" onPress={() => hand('chat')} testID="batch-to-chat" />
            </View>
          </If>
          {/* Agents outside MOGA, the one waiting or else the inbox */}
          <View tooltip={<Hint>{waiting() ? tr('feedback.to_mcp_hint', { who: waiter() }) : tr('feedback.to_inbox_hint')}</Hint>} testID="batch-leave-hint">
            <Button label={tr('feedback.outside')} icon="plug" variant="filled" onPress={() => hand('agents')} testID="batch-send-all" />
          </View>
        </View>
      </If>
    </View>
  );
}

/** 发送 · n (a green dot: an agent waits for it), or 批注记录 with nothing kept; the list opens over it. The trailing half
 * of the split button 批注 leads (item-notes.tsx), or `alone` where there is nothing to write on. Without room for
 * `words`, its icon and the count. */
export function HandFeedback(props: { words: boolean; alone?: boolean }) {
  const start = signal<'kept' | 'handed'>('kept');
  watchListeners();
  const toggle = () => {
    const o = !handOpen();
    keptFirst.set(false);
    if (o) start.set(held() ? 'kept' : 'handed');
    handOpen.set(o);
  };
  return (
    <Popover
      open={handOpen()}
      onOpenChange={({ open: o }) => handOpen.set(o)}
      placement="top"
      align="start"
      offset={6}
      margin={8}
      popupClass="rounded-(--radius-lg) bg-surface-container-high shadow-lg"
      trigger={
        <View tooltip={<Hint off={handOpen()}>{waiting() ? tr('feedback.waiting_hint', { who: waiter() }) : tr('feedback.hand_hint')}</Hint>}>
          <Button
            split={props.alone ? undefined : 'end'}
            label={held() ? tr('feedback.hand', { n: held() }) : tr('feedback.batch')}
            icon={held() ? 'send' : 'list'}
            wordless={!props.words || !held()}
            count={held()}
            onPress={toggle}
            testID="hand-feedback"
          />
          {/* said by the button it names, not on the snack bar, which lies over this row */}
          <If when={keptFirst() && held() && !handOpen()}>
            <View
              class="absolute bottom-full left-0 mb-(--space-2) rounded-(--radius) bg-inverse-surface px-(--space-4) py-(--space-3) shadow-lg"
              style={{ width: 300, pointerEvents: 'none' }}
              testID="kept-first"
            >
              <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-inverse-on-surface">{tr('feedback.kept_first')}</Text>
            </View>
          </If>
          <If when={waiting()}>
            {/* an agent of the person's own waits in wait_feedback */}
            <View
              class="absolute right-(--space-0) top-(--space-0) h-2.5 w-2.5 rounded-(--radius-full) bg-label-green"
              style={{ pointerEvents: 'none' }}
              testID="hand-waiting"
            />
          </If>
        </View>
      }
    >
      <If when={handOpen()}>
        <Batch
          start={start()}
          done={() => handOpen.set(false)}
          class="gap-(--space-2) p-(--space-3)"
          style={{ width: 400, maxHeight: 480 }}
          testID="batch-popup"
        />
      </If>
    </Popover>
  );
}
