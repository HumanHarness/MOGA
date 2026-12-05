// Follow mode (跟随): while the agent works, the preview goes where it changes and looks, as a press of that call's chip
// would (open-element.ts): the composition's tab, the elements it changed picked, the playhead at the start of the
// change (or at the moment a look asked for), playing from there. The rules are follow-plan.ts's: each target stays at
// least DWELL_MS and faster ones are skipped for the latest; edits and looks only; never while the preview is not on
// screen (follow does not open it); a pick, a scrub, a tab switch or a press of play by the person pauses following
// until their next message or a press of the toggle. When the reply ends, the preview stops on its last change, paused
// at its start. On by default; the toggle in the conversation's header turns it off on this device (moga.follow).
import { signal, Storage, untracked, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { Message } from '../api';
import { active, chat, playhead, playing, selection, timeline } from '../store';
import { isOpen, PREVIEW } from '../panels';
import { perScope, scoped, scopeEffect } from '../scope';
import { IconButton } from '../ui/button';
import { Chip } from '../ui/chip';
import { itemsOf, touchesOf } from './call-touches';
import { Dwell, following, takenOver, targetOf, type Target } from './follow-plan';
import { openElement } from './open-element';

/** On or off, kept on this device. */
export const followOn = signal(true);
void Storage.getItem('moga.follow').then((v) => v === 'off' && followOn.set(false));
const setOn = (on: boolean) => {
  followOn.set(on);
  void Storage.setItem('moga.follow', on ? 'on' : 'off');
};
/** The person took over during this reply: following waits for their next message. */
export const followPaused = scoped(false);

/** How long after the follower moved the preview a change there is still its own (the tab loading, the pick). */
const OWN_MS = 600;
/** How long a move the follower started may take to land (a composition's timeline on its way). */
const LANDING_MS = 5000;
/** A playhead move smaller than this (s) is playback settling on a frame, not a scrub. */
const SCRUB_S = 0.1;

type State = {
  dwell: Dwell;
  timer?: ReturnType<typeof setTimeout>;
  seen: Record<string, number>;
  ownUntil: number;
  last: Target | null;
  running: string | null;
  said?: string;
  /** The playhead as last seen, to tell a scrub from playback settling. */
  head: number;
};
const state = perScope((): State => ({ dwell: new Dwell(), seen: {}, ownUntil: 0, last: null, running: null, head: 0 }));

/** The reply being written now, if any. */
const runningReply = (): Message | undefined => {
  const ms = chat()?.messages ?? [];
  const m = ms[ms.length - 1];
  return m?.role === 'agent' && m.status === 'running' ? m : undefined;
};
const previewShown = () => isOpen(PREVIEW);
const mayFollow = () => following({ on: followOn(), paused: followPaused(), previewShown: previewShown() });

/** Moves the preview to a target: playing from it while the reply runs, paused on it once it has ended. */
function go(t: Target, play: boolean) {
  const s = state();
  s.ownUntil = Date.now() + LANDING_MS;
  if (t.edit) s.last = t;
  const [first, ...also] = t.elements;
  openElement({
    composition: t.composition,
    ...(first ? { id: first } : {}),
    ...(also.length ? { also } : {}),
    ...(t.t === undefined ? {} : { t: t.t }),
    seek: 'start',
    quiet: true,
    done: () => {
      s.ownUntil = Date.now() + OWN_MS;
      playing.set(play);
    },
  });
}

function schedule() {
  const s = state();
  clearTimeout(s.timer);
  const due = s.dwell.dueAt();
  if (due === null) return;
  s.timer = setTimeout(
    () => {
      const t = s.dwell.take(Date.now());
      if (t && mayFollow()) go(t, true);
    },
    Math.max(0, due - Date.now()),
  );
}

// each call as it comes: what it changed or looked at becomes a target
scopeEffect(() => {
  const m = runningReply();
  const tools = m?.tools ?? [];
  untracked(() => {
    const s = state();
    if (!m) return;
    if (s.running !== m.id) {
      s.running = m.id;
      s.last = null;
    }
    const from = s.seen[m.id] ?? 0;
    // a call is followed once it has landed (its answer came, or something came after it), so the frame shows the
    // change; one that failed changed nothing
    let to = from;
    while (to < tools.length && (tools[to]!.ok !== undefined || to < tools.length - 1)) to++;
    if (to <= from) return;
    s.seen[m.id] = to;
    if (!mayFollow()) return;
    const touches = touchesOf(tools);
    const items = itemsOf(tools);
    for (let k = from; k < to; k++) {
      const t = targetOf(tools[k]!.name, touches[k] ?? [], items[k] ?? []);
      if (!t) continue;
      const now = s.dwell.push(t, Date.now());
      if (now) go(now, true);
    }
    schedule();
  });
});

// the reply ended: stop on its last change, paused at its start
scopeEffect(() => {
  const m = runningReply();
  untracked(() => {
    const s = state();
    if (m || !s.running) return;
    s.running = null;
    clearTimeout(s.timer);
    s.dwell.clear();
    if (s.last && mayFollow()) go(s.last, false);
    s.last = null;
  });
});

// the person's next message (or another conversation): following goes on
scopeEffect(() => {
  const said = `${chat()?.id ?? ''}:${(chat()?.messages ?? []).filter((m) => m.role === 'user').length}`;
  untracked(() => {
    const s = state();
    if (s.said === said) return;
    s.said = said;
    followPaused.set(false);
  });
});

/** Watches one thing the person can change on the preview; a change the follower did not make pauses it. */
function watch(kind: 'pick' | 'tab' | 'scrub' | 'play', read: () => unknown, extra?: () => { kind?: 'stop'; atEnd?: boolean } | null) {
  scopeEffect(() => {
    void read();
    untracked(() => {
      const s = state();
      const e = extra?.();
      if (e === null) return;
      const byFollow = Date.now() < s.ownUntil;
      if (followOn() && takenOver({ kind: e?.kind ?? kind, byFollow, running: !!runningReply(), atEnd: e?.atEnd })) {
        followPaused.set(true);
        clearTimeout(s.timer);
        s.dwell.clear();
      }
    });
  });
}
watch('pick', selection);
watch('tab', active);
// a scrub moves the playhead while it is not playing (playback moves it on its own, and settles it on a whole frame
// when it stops: a jump smaller than SCRUB_S is not a person's)
watch('scrub', playhead, () => {
  const s = state();
  const was = s.head;
  s.head = playhead();
  return playing() || Math.abs(s.head - was) < SCRUB_S ? null : {};
});
// play pressed, or stopped before its end (the end of the film stops by itself)
watch('play', playing, () => (playing() ? {} : { kind: 'stop', atEnd: playhead() >= (timeline()?.duration ?? 0) - SCRUB_S }));

/** The toggle at the right of the conversation's header: on (filled), off, or paused for this reply (with a chip that
 * says so and takes following up again). */
export function FollowToggle() {
  const paused = () => followOn() && followPaused() && !!runningReply();
  return (
    <View class="flex-row items-center gap-(--space-1)">
      <If when={paused()}>
        <Chip
          size="sm"
          tone="secondary"
          label={tr('follow.paused')}
          hint={tr('follow.resume')}
          onPress={() => followPaused.set(false)}
          testID="follow-resume"
        />
      </If>
      <IconButton
        icon="scan-eye"
        size="sm"
        selected={followOn() && !followPaused()}
        label={followOn() ? (followPaused() ? tr('follow.paused_hint') : tr('follow.on')) : tr('follow.off')}
        onPress={() => (followOn() && followPaused() ? followPaused.set(false) : setOn(!followOn()))}
        testID="follow-toggle"
      />
    </View>
  );
}
