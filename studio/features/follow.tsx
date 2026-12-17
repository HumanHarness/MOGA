// Follow mode (跟随, docs/decisions/studio.md#follow-mode): the preview goes where a participant on the project is
// (presence.tsx): the composition they have in front, the elements they picked or are changing, the moment they stopped
// at or a look asked for. Anyone can be followed from the list of who is here (a person's other window, Claude Code or
// Codex through moga mcp, a chat's agent); while a reply runs, the open chat's own agent is followed by itself unless the
// toggle in the conversation's header turned that off on this device (moga.follow). The rules are follow-plan.ts's:
// each target stays at least DWELL_MS and faster ones are skipped for the latest; never while the preview is not on
// screen (follow does not open it); a pick, a scrub, a tab switch or a press of play by the person pauses following
// until their next message, the toggle or the chip that says whom it follows. When the chat's reply ends, the preview
// stops on its last change, paused at its start.
import { signal, Storage, untracked } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { Message } from '../api';
import { active, chat, playhead, playing, selection, timeline } from '../store';
import { isOpen, PREVIEW } from '../panels';
import { perScope, scoped, scopeEffect } from '../scope';
import { IconButton } from '../ui/button';
import { Chip } from '../ui/chip';
import { Dwell, following, nextTarget, takenOver, targetKey, targetOf, type Target } from './follow-plan';
import { openElement } from './open-element';
import { Face, followedId, presence, type Participant } from './presence';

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
  /** The target last taken in, so the same one said again is not a new one. */
  key: string;
  /** An agent's change said, waiting for its call to answer before it is followed. */
  waiting: Target | null;
  ownUntil: number;
  last: Target | null;
  running: string | null;
  said?: string;
  /** The playhead as last seen, to tell a scrub from playback settling. */
  head: number;
};
const state = perScope((): State => ({ dwell: new Dwell(), key: '', waiting: null, ownUntil: 0, last: null, running: null, head: 0 }));

/** The reply being written now, if any. */
const runningReply = (): Message | undefined => {
  const ms = chat()?.messages ?? [];
  const m = ms[ms.length - 1];
  return m?.role === 'agent' && m.status === 'running' ? m : undefined;
};
/** Whom the preview follows: the one picked in the list, otherwise the open chat's agent while its reply runs. */
export const followedNow = (): Participant | undefined => {
  const id = followedId() ?? (followOn() && runningReply() && chat() ? `chat-${chat()!.id}` : null);
  return id ? presence().find((p) => p.id === id) : undefined;
};
const previewShown = () => isOpen(PREVIEW);
const mayFollow = () => following({ on: !!followedNow(), paused: followPaused(), previewShown: previewShown() });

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
      if (t && mayFollow()) go(t, t.play);
    },
    Math.max(0, due - Date.now()),
  );
}

// where the followed one is, each time it moves: a target
scopeEffect(() => {
  const p = followedNow();
  // taking following up again (or the preview shown again) goes where they are now
  const key = p && mayFollow() ? `${p.id}:${p.state}:${targetKey(targetOf(p))}` : '';
  untracked(() => {
    const s = state();
    // the one picked in the list left the project: nobody is followed
    if (!p && followedId() && !presence().some((x) => x.id === followedId())) followedId.set(null);
    if (key === s.key) return;
    s.key = key;
    if (!key) return void (s.waiting = null);
    const next = nextTarget(p!, s.waiting);
    s.waiting = next.waiting;
    if (!next.show) return;
    const now = s.dwell.push(next.show, Date.now());
    if (now) go(now, now.play);
    schedule();
  });
});

// the chat's reply ended: following its agent stops on its last change, paused at its start
scopeEffect(() => {
  const m = runningReply();
  untracked(() => {
    const s = state();
    if (m) {
      if (s.running !== m.id) {
        s.running = m.id;
        s.last = null;
      }
      return;
    }
    if (!s.running) return;
    s.running = null;
    if (followedId()) return;
    clearTimeout(s.timer);
    s.dwell.clear();
    if (s.last && following({ on: followOn(), paused: followPaused(), previewShown: previewShown() })) go(s.last, false);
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
      if (followOn() && takenOver({ kind: e?.kind ?? kind, byFollow, running: !!followedNow(), atEnd: e?.atEnd })) {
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

/** The toggle at the right of the conversation's header: following the chat's agent on (tonal, as the preview header's
 * toggles are) or off on this device; standard while paused, and a press takes following up again. Whom the preview follows shows on the preview itself
 * (FollowChip). */
export function FollowToggle() {
  return (
    <IconButton
      icon="scan-eye"
      size="sm"
      variant={followOn() && !followPaused() ? 'tonal' : 'standard'}
      label={followOn() ? (followPaused() ? tr('follow.paused_hint') : tr('follow.on')) : tr('follow.off')}
      onPress={() => (followOn() && followPaused() ? followPaused.set(false) : setOn(!followOn()))}
      testID="follow-toggle"
    />
  );
}

/** In the preview's header while it follows someone: their face and "正在跟随 Claude Code", or "已暂停跟随" once the
 * person took over (pressed, it follows again); its ✕ stops following them (for the chat's agent, until its next reply). */
export function FollowChip() {
  const p = followedNow;
  // a chat's agent goes by the chat's title in the list, which can be long: here it is the agent of the chat in view
  const name = () => (p()?.chat ? tr('follow.chat_agent') : p()!.name);
  return (
    <If when={p()}>
      <Chip
        size="sm"
        tone={followPaused() ? 'neutral' : 'secondary'}
        mark={Face({ p: p()!, size: 16 })}
        label={followPaused() ? tr('follow.paused') : tr('follow.following', { name: name() })}
        hint={followPaused() ? tr('follow.resume') : tr('follow.following', { name: name() })}
        onPress={() => followPaused.set(false)}
        onRemove={() => (followedId() ? followedId.set(null) : followPaused.set(true))}
        testID={followPaused() ? 'follow-resume' : 'follow-chip'}
      />
    </If>
  );
}
