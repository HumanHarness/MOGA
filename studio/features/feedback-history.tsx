// 反馈与历史: what was said about the film and every change it led to, in one list, newest first. A piece of feedback
// heads a card and the changes made for it follow under it (the agent names the feedback a change answers), so each
// reads as a thread: what the person said, each try, what they kept. A change made for no feedback is a card of its
// own, as is a person's own edit. A change waits for a look when the agent was less sure of it than the person's
// threshold; it is kept or taken back from its row, and kept it simply stays in the history. Any step takes feedback
// of its own (写反馈): the box at the foot of the panel sends it to the agent as a prompt, kept as a note on the step,
// so the change the agent makes for it joins its thread. While a compare tab is in front, the head of the panel holds
// how the two are looked at and the change looked at, so the preview has no panel of its own.
import { Scroll, View } from 'nsh';
import { Button, IconButton } from '../ui/button';
import { Chip } from '../ui/chip';
import { TextField } from '../ui/field';
import { Empty } from '../ui/surface';
import { ListCard } from '../ui/list';
import { op, type Commit } from '../api';
import { composition, error, loadVersions, mention, playhead, refresh, send, tell, timeline, versions } from '../store';
import { Compose, FeedbackRow, items, type Item } from './comments';
import { commitTitle, historyFilter, HistoryTools, Row, runsOf, shown, waitsFor, writingOn, type HistoryFilter } from './history';
import { Comparing } from './inbox';
import { changes, clip, queue } from './review';
import { t as tr } from 'nsh/i18n';
import { here, scoped, scopedComputed } from '../scope';

type Entry = { kind: 'thread'; key: string; it: Item; runs: Commit[][]; at: number } | { kind: 'run'; key: string; run: Commit[]; at: number };

/** When a piece of feedback was said, or last spoken to: a mark's own time, its thread's last word, else its id's. */
function saidAt(it: Item) {
  const t = Date.parse(it.example?.createdAt ?? it.note?.thread?.at(-1)?.at ?? '');
  if (Number.isFinite(t)) return t;
  // a note's id is n + the time it was made in base 36 + one random byte in hex
  const id = it.note?.id ?? it.example?.id ?? '';
  const n = parseInt(id.slice(1, -2), 36);
  return Number.isFinite(n) ? n : 0;
}
const idOf = (it: Item) => it.note?.id ?? it.example?.id ?? '';
const lastAt = (run: Commit[]) => Math.max(...run.map((c) => Date.parse(c.at)));

/** Feedback with the steps made for it, and every other run of steps on its own, newest first. A step goes to the
 * feedback it names, so one agent turn that answered two comments shows under each the step it made for it. */
const entries = scopedComputed((): Entry[] => {
  const feedback = items();
  const steps = shown();
  const answers = (it: Item, c: Commit) => {
    const id = idOf(it);
    return !!c.feedback?.includes(id) || !!it.note?.thread?.some((r) => r.commit === c.id) || !!it.note?.attempts?.some((a) => a.commits.includes(c.id));
  };
  const taken = new Set<string>();
  const threads: Entry[] = feedback
    // newest feedback first takes the steps that answer it, so a step naming two pieces of feedback sits under the later
    .sort((a, b) => saidAt(b) - saidAt(a))
    .map((it) => {
      const mine = steps.filter((c) => !taken.has(c.id) && answers(it, c));
      for (const c of mine) taken.add(c.id);
      return {
        kind: 'thread' as const,
        key: `fb-${it.key}`,
        it,
        runs: mine.length ? [mine] : [],
        at: Math.max(saidAt(it), ...mine.map((c) => Date.parse(c.at))),
      };
    });
  const alone: Entry[] = runsOf(steps.filter((c) => !taken.has(c.id))).map((run) => ({ kind: 'run' as const, key: `run-${run[0]!.id}`, run, at: lastAt(run) }));
  return [...threads, ...alone].sort((a, b) => b.at - a.at);
});
const listed = scopedComputed(() => {
  const f = historyFilter();
  if (f === 'changes') return runsOf(shown()).map((run): Entry => ({ kind: 'run', key: `run-${run[0]!.id}`, run, at: lastAt(run) }));
  return entries().filter((e) =>
    f === 'feedback' ? e.kind === 'thread' : f === 'waiting' ? (e.kind === 'thread' ? e.runs.flat() : e.run).some(waitsFor) : true,
  );
});

const FILTERS: HistoryFilter[] = ['all', 'waiting', 'feedback', 'changes'];

/** Feedback and the changes made for it, one card: the feedback first, then each step in order, newest first. */
function Thread(props: { e: Extract<Entry, { kind: 'thread' }> }) {
  const steps = props.e.runs.flat();
  const about = props.e.it.note?.about ? versions().find((c) => c.id === props.e.it.note!.about) : undefined;
  const latest = () => versions()[0]?.id;
  return (
    <View class="gap-(--space-2)" testID={`thread-${props.e.key}`}>
      {about ? <Chip size="sm" icon="rotate-ccw-clock" label={tr('history.about_step', { title: clip(commitTitle(about), 24) })} /> : null}
      <ListCard>
        <FeedbackRow it={props.e.it} fps={timeline()?.fps ?? 30} index={0} count={steps.length + 1} />
        {steps.map((c, i) => (
          <Row c={c} latest={c.id === latest()} index={i + 1} count={steps.length + 1} />
        ))}
      </ListCard>
    </View>
  );
}

const draft = scoped('');
/** Feedback on one step: kept as a note about it (on the open composition, where its change is), and sent to the
 * agent with the note, so the change it makes for it answers it. */
async function sendFeedback() {
  const on = writingOn();
  const text = draft().trim();
  if (!on || !text) return;
  const w = here();
  const c = versions().find((x) => x.id === on.id);
  const units = c?.parent ? (changes()[`${c.parent}..${c.id}`]?.units ?? []) : [];
  const comp = composition();
  const u = units.find((x) => x.composition === comp);
  const note = comp
    ? await op<{ id: string }>('add_note', {
        composition: comp,
        t: u?.at ?? playhead(),
        text,
        about: on.id,
        ...(u?.scene ? { scene: u.scene } : {}),
        ...(u?.layer ? { layer: u.layer } : {}),
      }).catch(() => null)
    : null;
  await w.run(async () => {
    if (note && comp) mention({ kind: 'note', id: note.id, composition: comp, label: tr('history.feedback_ref', { title: clip(on.title, 16) }) });
    writingOn.set(null);
    draft.set('');
    error.set('');
    await send(tr('history.feedback_prompt', { title: on.title, text }));
  });
  w.run(() => {
    void refresh();
    tell(error() ? tr('history.feedback_not_sent') : tr('history.feedback_sent'));
  });
}

/** At the foot of the panel while feedback is being written on a step. */
function FeedbackOnStep() {
  return (
    <If when={writingOn()}>
      <View class="gap-(--space-2) px-(--space-4) pb-(--space-4) pt-(--space-2)" testID="step-feedback">
        <View class="flex-row items-center gap-(--space-2)">
          <View class="min-w-0 flex-1 flex-row">
            <Chip size="sm" icon="message-square-plus" tone="primary" label={tr('history.feedback_on', { title: clip(writingOn()!.title, 24) })} />
          </View>
          <IconButton icon="x" label={tr('common.cancel')} size="sm" onPress={() => writingOn.set(null)} testID="step-feedback-cancel" />
        </View>
        <View class="flex-row items-end gap-(--space-2)">
          <View class="flex-1">
            <TextField
              value={draft()}
              onChange={draft.set}
              onSubmit={() => void sendFeedback()}
              autoFocus
              label={tr('history.write_feedback')}
              placeholder={tr('history.feedback_hint')}
              testID="step-feedback-text"
            />
          </View>
          <Button label={tr('history.feedback_send')} icon="arrow-up" size="sm" onPress={() => void sendFeedback()} testID="step-feedback-send" />
        </View>
      </View>
    </If>
  );
}

export function FeedbackHistoryPane() {
  void loadVersions();
  const label = (f: HistoryFilter) => (f === 'waiting' ? tr('history.filter_waiting', { n: queue().length }) : tr(`history.filter_${f}`));
  const latest = () => versions()[0]?.id;
  return (
    <View class="flex-1">
      <Scroll class="flex-1" contentClass="gap-(--space-4) px-(--space-4) pt-(--space-1) pb-(--space-6)" testID="history">
        <Compose />
        <Comparing />
        <View class="gap-(--space-2)">
          <View class="flex-row flex-wrap items-center gap-(--space-2)">
            {FILTERS.map((f) => (
              <Chip label={label(f)} selected={historyFilter() === f} onPress={() => historyFilter.set(f)} testID={`history-filter-${f}`} />
            ))}
          </View>
          <HistoryTools />
        </View>
        {listed().map((e) =>
          e.kind === 'thread' ? (
            <Thread e={e} />
          ) : (
            <ListCard>
              {e.run.map((c, i) => (
                <Row c={c} latest={c.id === latest()} index={i} count={e.run.length} />
              ))}
            </ListCard>
          ),
        )}
        <If when={!listed().length}>
          <If when={historyFilter() === 'waiting'} else={<Empty icon="rotate-ccw-clock" title={tr('history.empty_title')} body={tr('history.empty_body')} />}>
            <Empty icon="check-check" title={tr('review.all_done')} body={tr('inbox.empty_body')} />
          </If>
        </If>
      </Scroll>
      <FeedbackOnStep />
    </View>
  );
}
