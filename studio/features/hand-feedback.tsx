// The batch of notes, by 批注 under the play bar (docs/decisions/studio.md#feedback-batch). Every note the person keeps
// waits in it, unseen by any agent, the way a review's comments wait until it is sent. 交给 Agent · n opens the list: the
// notes still kept, each sent on its own or deleted, and the ones already handed with whether an agent has read them.
// It sends the whole batch to whoever listens: an agent of the person's own waiting in wait_feedback (over MCP, the CLI),
// the built-in one (its notes go into the chat's composer as quotes), or, with neither, the inbox the next agent reads.
// With both, it goes to the waiting one unless the person picks the chat, kept on this device.
import { cleanup, effect, Scroll, signal, Storage, Text, View } from 'nsh';
import { Popover } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Button, Hint, IconButton } from '../ui/button';
import { Segmented } from '../ui/tabs';
import { ListRow } from '../ui/list';
import { here } from '../scope';
import { op, type Note } from '../api';
import { composition, quote, refresh, timeline } from '../store';
import { onRail } from '../panels';
import { span } from './draft';
import { seek } from './feedback';

/** The person's notes on the composition in front: kept for the batch, or handed and still open. */
const mine = () => (timeline()?.notes ?? []).filter((n) => !n.mark && (n.by?.kind ?? n.author) === 'person');
const kept = () => mine().filter((n) => n.held);
const handed = () => mine().filter((n) => !n.held && n.status === 'open');
/** How many notes wait in the batch on the composition in front. */
export const held = () => kept().length;

/** Who listens now (feedback_state): agents waiting in wait_feedback, and the handed notes one has read. */
const state = signal<{ waiting: { client?: string }[]; read: string[] }>({ waiting: [], read: [] });
async function look() {
  const c = composition();
  if (!c) return;
  const w = here();
  const s = await op<{ waiting: { client?: string }[]; read: string[] }>('feedback_state', { composition: c }).catch(() => null);
  if (s) w.run(() => state.set(s));
}

type Target = 'mcp' | 'chat' | 'inbox';
const PICK_KEY = 'moga.hand-to';
/** With both listening: the waiting agent (mcp) unless the person picked the chat. */
const pick = signal<'mcp' | 'chat'>('mcp');
void Storage.getItem(PICK_KEY).then((v) => (v === 'mcp' || v === 'chat') && pick.set(v));
const choose = (v: 'mcp' | 'chat') => {
  pick.set(v);
  void Storage.setItem(PICK_KEY, v);
};
const waiting = () => state().waiting.length > 0;
const chatOn = () => onRail('chat');
export const target = (): Target => (waiting() && chatOn() ? pick() : waiting() ? 'mcp' : chatOn() ? 'chat' : 'inbox');
/** The waiting agent's program, as it named itself (Claude Code, Cursor), else Agent. */
const waiter = () => state().waiting.find((w) => w.client)?.client ?? 'Agent';

/** Hands notes on this composition over (all kept, or `ids`): an agent waiting gets them at once, the chat as quotes. */
export async function handFeedback(ids?: string[]) {
  const w = here();
  const c = composition();
  const to = target();
  const r = await op<{ handed: number; ids: string[] }>('hand_feedback', { composition: c, ...(ids ? { ids } : {}) });
  await w.run(async () => {
    if (to === 'chat') for (const id of r.ids) quote({ kind: 'note', composition: c, id });
    await refresh();
  });
  void look();
  return r.handed;
}
async function drop(id: string) {
  const w = here();
  await op('remove_example', { id });
  await w.run(refresh);
}

const SEND_LABEL: Record<Target, Parameters<typeof tr>[0]> = { mcp: 'feedback.hand_to', chat: 'feedback.hand_chat', inbox: 'feedback.hand_inbox' };
const TARGET_HINT: Record<Target, Parameters<typeof tr>[0]> = {
  mcp: 'feedback.to_mcp_hint',
  chat: 'feedback.to_chat_hint',
  inbox: 'feedback.to_inbox_hint',
};

/** One note in the list: its words, where and when (a press goes there), whether an agent read it, and what to do with it. */
function Row(props: { n: Note; index: number; count: number }) {
  const n = props.n;
  const read = () => state().read.includes(n.id);
  const said = () => (n.held ? '' : ` · ${read() ? tr('feedback.agent_read') : tr('feedback.agent_unread')}`);
  return (
    <ListRow
      index={props.index}
      count={props.count}
      icon="message-square"
      headline={n.text}
      supporting={`${n.layer ?? n.track ?? composition()} · ${span(n.t, n.to)}${said()}`}
      onPress={() => seek(n.t)}
      trailing={
        <>
          <If when={n.held}>
            <IconButton icon="send" label={tr('feedback.send_one')} size="sm" onPress={() => void handFeedback([n.id])} testID={`batch-send-${n.id}`} />
          </If>
          <IconButton icon="trash" label={tr('feedback.delete_note')} size="sm" onPress={() => void drop(n.id)} testID={`batch-delete-${n.id}`} />
        </>
      }
      testID={`batch-row-${n.id}`}
    />
  );
}

/** 交给 Agent · n by 批注 (a green dot: an agent waits for it), or 批注记录 with nothing kept; the list opens under it. */
export function HandFeedback() {
  const open = signal(false);
  const tab = signal<'kept' | 'handed'>('kept');
  // who listens changes with no file of the composition changing: looked at every few seconds while it shows
  effect(() => {
    if (!composition()) return;
    void look();
    const timer = setInterval(() => void look(), 4000);
    return () => clearInterval(timer);
  });
  cleanup(() => state.set({ waiting: [], read: [] }));
  const shown = () => (held() ? tab() : 'handed');
  const rows = () => (shown() === 'kept' ? kept() : handed());
  const toggle = () => {
    const o = !open();
    if (o) tab.set(held() ? 'kept' : 'handed');
    open.set(o);
  };
  return (
    <Popover
      open={open()}
      onOpenChange={({ open: o }) => open.set(o)}
      placement="top"
      align="start"
      offset={6}
      margin={8}
      popupClass="rounded-(--radius-lg) bg-surface-container-high shadow-lg"
      trigger={
        <View tooltip={<Hint off={open()}>{waiting() ? tr('feedback.waiting_hint', { who: waiter() }) : tr('feedback.hand_hint')}</Hint>}>
          <If
            when={held()}
            else={<IconButton icon="list" label={tr('feedback.batch')} variant={open() ? 'tonal' : 'standard'} onPress={toggle} testID="hand-feedback" />}
          >
            <Button label={tr('feedback.hand', { n: held() })} icon="send" variant="filled" onPress={toggle} testID="hand-feedback" />
          </If>
          <If when={waiting()}>
            {/* an agent of the person's own waits in wait_feedback */}
            <View
              class="absolute right-(--space-0) top-(--space-0) h-2.5 w-2.5 rounded-(--radius-full) border-2 border-primary bg-label-green"
              style={{ pointerEvents: 'none' }}
              testID="hand-waiting"
            />
          </If>
        </View>
      }
    >
      <View class="gap-(--space-2) p-(--space-3)" style={{ width: 400, maxHeight: 480 }} testID="batch-popup">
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
            {rows().map((n, i) => (
              <Row n={n} index={i} count={rows().length} />
            ))}
          </If>
        </Scroll>
        <If when={shown() === 'kept' && held()}>
          <View class="flex-row items-center gap-(--space-2) pt-(--space-1)">
            <View class="min-w-0 flex-1 gap-(--space-1)">
              <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID="batch-target-hint">
                {tr(TARGET_HINT[target()], { who: waiter() })}
              </Text>
              <If when={waiting() && chatOn()}>
                <Segmented
                  value={pick()}
                  items={[
                    { value: 'mcp' as const, label: waiter() },
                    { value: 'chat' as const, label: tr('feedback.to_chat') },
                  ]}
                  onChange={choose}
                  testID="batch-to"
                />
              </If>
            </View>
            <Button
              label={tr(SEND_LABEL[target()], { who: waiter(), n: held() })}
              icon="send"
              variant="filled"
              onPress={() => void handFeedback().then(() => open.set(false))}
              testID="batch-send-all"
            />
          </View>
        </If>
      </View>
    </Popover>
  );
}
