// Who else is on this project on this computer (docs/decisions/studio.md#presence): the other Studio windows (people)
// and the agents calling operations (a chat's agent, Claude Code or Codex through moga mcp, a moga command). The server
// keeps the list (ops/presence.ts) and sends it on the event stream whenever it changes (live.ts); this window says it
// is there itself (presence_set) while its event stream listens: where it is when that changes (the composition in front,
// the elements picked), a heartbeat every 15 s, and gone when it closes. The preview's header shows the others as a stack of faces:
// a person round, an agent a rounded square, a ring while it edits, faded while it is away; pressed, the list of them
// with what each is doing and where.
import { signal, Text, untracked, View } from 'nsh';
import { Button as Press, Popover } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { base, op } from '../api';
import { composition, info, playhead, playing, selection } from '../store';
import { here, perScope, scoped } from '../scope';
import { Hint, IconButton } from '../ui/button';
import { Icon } from '../ui/icon';
import { LABELS, LOOK, type Label } from '../ui/labels';
import { account } from './account';

export type PresenceState = 'here' | 'looking' | 'editing' | 'away';
export type Participant = {
  id: string;
  kind: 'person' | 'agent';
  name: string;
  client?: string;
  chat?: string;
  /** on another device of the project's live sync: its name */
  device?: string;
  state: PresenceState;
  where?: { composition?: string; elements?: string[]; t?: number };
};

/** The participant this window was asked to follow from the list (follow.tsx moves the preview where they are), if any. */
export const followedId = scoped<string | null>(null);
/** Everyone on the project, as the server last said (this window too). */
export const presence = scoped<Participant[]>([]);
/** This window's own id, made once per window. */
const windowId = perScope(() => Math.random().toString(36).slice(2, 12));
export const myPresenceId = () => `window-${windowId()}`;
/** Everyone but this window. */
export const others = () => presence().filter((p) => p.id !== myPresenceId());
/** The others on the composition in front, not away: what the stage outlines and the play bar marks for them. */
export const othersHere = () => others().filter((p) => p.state !== 'away' && !!p.where?.composition && p.where.composition === composition());
/** The elements the others here have picked or are changing, as the stage follows them (scene unknown: the stage finds
 * an element by its id alone). At most 200 (presence_set's own limit). */
export const othersPicks = () => {
  const seen = new Set<string>();
  for (const p of othersHere()) for (const e of p.where?.elements ?? []) seen.add(e);
  return [...seen].slice(0, 200).map((layer) => ({ scene: '', layer }));
};

/** How often this window says it is still there (the server's BEAT_MS). */
const BEAT_MS = 15_000;
/** How often this window looks at whether where it is changed (and says it once, however many picks came between). */
const SETTLE_MS = 1000;
/** The ring round a face (px): the panel's colour between faces, the participant's own while it edits. */
const RING = 2;
/** The most faces in the stack; the rest is a count. */
const SHOWN = 3;

/** The web page, where there is one: closing it says this window is gone. */
const page = globalThis as { addEventListener?: (type: string, f: () => void) => void; removeEventListener?: (type: string, f: () => void) => void };

/** What this window says now: where it is, and its name (signed in, theirs; otherwise a Studio window). */
function sayNow() {
  const c = composition();
  const elements = [...new Set((selection()?.picks ?? []).map((p) => p.layer))].slice(0, 200);
  // the playhead where it stopped: never while it plays, so the others' bars are not redrawn every frame
  const t = c && !playing() ? Math.round(playhead() * 100) / 100 : undefined;
  const where = { ...(c ? { composition: c } : {}), ...(elements.length ? { elements } : {}), ...(t !== undefined ? { t } : {}) };
  return { state: elements.length ? 'looking' : 'here', where, name: account()?.name || tr('presence.window') };
}

/** Says this window is on the project, for as long as the event stream listens (live.ts): what changed, once a second
 * at most, so a run of picks is said once it settles; otherwise a heartbeat every 15 s; gone as it stops or the page
 * closes. Answers how to stop. */
export function joinPresence(): () => void {
  const w = here();
  const id = windowId();
  const send = (input: object) => void w.run(() => op('presence_set', { id, ...input })).catch(() => {});
  let said = '';
  let at = 0;
  const tick = () =>
    w.run(() => {
      if (!untracked(info)) return;
      const now = Date.now();
      const r = untracked(sayNow);
      const key = JSON.stringify(r);
      if (key !== said) {
        said = key;
        at = now;
        send(r);
      } else if (now - at >= BEAT_MS) {
        at = now;
        // a heartbeat says who and where again, not the state: the server keeps the name (it would fall back to
        // "Studio") and, after it started again or this window came back from the page cache, has it all again
        send({ name: r.name, where: r.where });
      }
    });
  // gone, as the page goes too: a request kept alive past the page (an ordinary one is cancelled with it, and the
  // window would stay listed until the server finds it silent, 30 s, then away for a minute more)
  const gone = () =>
    said &&
    void fetch(`${w.run(base)}/api/ops/presence_set`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id, gone: true }),
      keepalive: true,
    }).catch(() => {});
  // back from the page cache after it said gone: says it all again on the next tick
  const back = () => void (said = '');
  const timer = setInterval(tick, SETTLE_MS);
  page.addEventListener?.('pagehide', gone);
  page.addEventListener?.('pageshow', back);
  return () => {
    clearInterval(timer);
    page.removeEventListener?.('pagehide', gone);
    page.removeEventListener?.('pageshow', back);
    gone();
  };
}

/** A participant's colour: the same one every time it shows. */
export function labelOf(id: string): Label {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return LABELS[Math.abs(h) % LABELS.length];
}
const mark = (p: Participant) => [...p.name.trim()][0]?.toUpperCase() ?? '?';
const stateWord = (s: PresenceState) => tr(`presence.state_${s}`);

/** One face: round for a person, a rounded square for an agent; a ring in its colour while it edits. */
export function Face(props: { p: Participant; size: number }) {
  const look = () => LOOK[labelOf(props.p.id)];
  const agent = () => props.p.kind === 'agent';
  const shape = () => (agent() ? 'rounded-(--radius-sm)' : 'rounded-(--radius-full)');
  return (
    <View
      style={{ padding: RING }}
      class={`${shape()} ${props.p.state === 'editing' ? look().solid : 'bg-surface-container-low'} ${props.p.state === 'away' ? 'opacity-50' : ''}`}
      testID={`presence-face-${props.p.state}`}
    >
      <View class={`${shape()} items-center justify-center ${look().fill}`} style={{ width: props.size, height: props.size }}>
        {agent() ? (
          <Icon name="bot" size={props.size > 24 ? 16 : props.size >= 20 ? 14 : 10} tone={look().onTone} />
        ) : (
          <Text class={`text-(length:--type-label-small) leading-(--type-label-small-line) font-semibold ${look().on}`}>{mark(props.p)}</Text>
        )}
      </View>
    </View>
  );
}

/** Where a participant is, in words: which other device (its name), the composition's title and how many elements. */
function whereWords(p: Participant): string {
  const on = p.device ?? '';
  const c = p.where?.composition;
  if (!c) return on;
  const title = info()?.compositions.find((x) => x.name === c)?.title || c;
  const n = p.where?.elements?.length ?? 0;
  const at = n ? tr('presence.where_elements', { composition: title, n }) : tr('presence.where', { composition: title });
  return on ? `${on} · ${at}` : at;
}

/** The preview header's stack of the others on the project, and the list of them under it. Nothing when alone. */
export function PresenceStack() {
  const open = signal(false);
  const shown = () => others().slice(0, SHOWN);
  const more = () => Math.max(0, others().length - SHOWN);
  return (
    <If when={others().length}>
      <Popover
        open={open()}
        onOpenChange={({ open: o }) => open.set(o)}
        placement="bottom"
        align="end"
        offset={6}
        margin={8}
        popupClass="rounded-(--radius-lg) bg-surface-container-high shadow-lg"
        trigger={
          <View tooltip={<Hint off={open()}>{tr('presence.title')}</Hint>}>
            <Press
              class={`h-8 flex-row items-center rounded-(--radius-full) pl-(--space-1) pr-(--space-2) ${open() ? 'bg-secondary' : 'hover:bg-surface-container-highest'}`}
              accessibilityLabel={tr('presence.count', { n: others().length })}
              onPress={() => open.set(!open())}
              testID="presence-stack"
            >
              {shown().map((p, i) => (
                <View style={{ marginLeft: i ? -6 : 0 }}>{Face({ p, size: 22 })}</View>
              ))}
              <If when={more()}>
                <Text class="ml-(--space-1) text-(length:--type-label-medium) leading-(--type-label-medium-line) tabular-nums text-muted-foreground">
                  {`+${more()}`}
                </Text>
              </If>
            </Press>
          </View>
        }
      >
        <View class="gap-(--space-1) py-(--space-2)" style={{ width: 280 }} testID="presence-list">
          <Text class="px-(--space-4) pb-(--space-1) text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground">
            {tr('presence.title')}
          </Text>
          {others().map((p) => (
            <View class="flex-row items-center gap-(--space-3) py-(--space-2) pl-(--space-4) pr-(--space-2)" testID="presence-row">
              {Face({ p, size: 28 })}
              <View class="min-w-0 flex-1">
                <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{p.name}</Text>
                <If when={whereWords(p)}>
                  <Text class="truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{whereWords(p)}</Text>
                </If>
              </View>
              <View class={`rounded-(--radius-full) px-(--space-2) ${p.state === 'editing' ? 'bg-primary-container' : 'bg-surface-container-highest'}`}>
                <Text
                  class={`text-(length:--type-label-small) leading-(--type-label-small-line) ${p.state === 'editing' ? 'text-on-primary-container' : 'text-muted-foreground'}`}
                >
                  {stateWord(p.state)}
                </Text>
              </View>
              {/* follow them: the preview goes where they are (follow.tsx); pressed again, it stops */}
              <IconButton
                icon="scan-eye"
                size="sm"
                selected={followedId() === p.id}
                label={followedId() === p.id ? tr('follow.stop') : tr('follow.person', { name: p.name })}
                onPress={() => {
                  followedId.set(followedId() === p.id ? null : p.id);
                  open.set(false);
                }}
                testID={`presence-follow-${p.id}`}
              />
            </View>
          ))}
          <View class="flex-row items-center gap-(--space-2) px-(--space-4) pt-(--space-1)">
            <Icon name="users" size={12} tone="muted-foreground" />
            <Text class="flex-1 text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
              {tr(others().some((p) => p.device) ? 'presence.devices' : 'presence.local')}
            </Text>
          </View>
        </View>
      </Popover>
    </If>
  );
}
