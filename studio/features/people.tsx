// Who said something in 反馈's threads, drawn (docs/decisions/feedback.md#thread-people): a person by their account's
// picture (or their initials), an agent by a shape of the M3 Expressive loading indicator in a colour label of its own, the
// shape and colour following from which agent it is (its program, or the MOGA conversation it answered), so it is the
// same one on every copy of the project and to every person on it, with nothing stored. Its name is the program its MCP
// client reported (Claude Code, Codex…); which model runs it is not something MCP says.
import { Canvas, Text, token, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { Who } from '../api';
import { Hint } from '../ui/button';
import { Icon } from '../ui/icon';
import { PTS, SEQUENCE } from '../ui/indicator';
import { LABELS, LOOK, type Label } from '../ui/labels';
import { account, Avatar } from './account';

/** Programs as people know them, by the name their MCP client reports. */
const PROGRAMS: Record<string, string> = {
  'claude-code': 'Claude Code',
  'claude-ai': 'Claude',
  codex: 'Codex',
  'codex-mcp-client': 'Codex',
  cursor: 'Cursor',
  'cursor-vscode': 'Cursor',
  gemini: 'Gemini CLI',
};

/** Which agent it is: the MOGA conversation it answered, else the program it runs in. */
const agentKey = (by?: Who) => (by?.chat ? 'moga' : (by?.client ?? 'agent'));

/** A person's or an agent's name, as a thread shows it over their words. */
export function nameOf(side: 'person' | 'agent', by?: Who): string {
  if (side === 'person') return by?.user && by.user.id !== account()?.id ? by.user.name : tr('history.me');
  const key = agentKey(by);
  return key === 'moga' ? tr('feedback.agent_moga') : (PROGRAMS[key.toLowerCase()] ?? by?.client ?? 'Agent');
}

/** An agent's shape and colour: the same agent always the same pair, different agents most often different ones. */
function lookOf(key: string): { shape: (typeof SEQUENCE)[number]; label: Label } {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  const n = h >>> 0;
  return { shape: SEQUENCE[n % SEQUENCE.length]!, label: LABELS[Math.floor(n / SEQUENCE.length) % LABELS.length]! };
}

/** An agent's picture: its shape filled in its colour, the first letter of its name on it. */
function ShapeAvatar(props: { by?: Who; size: number }) {
  const look = () => lookOf(agentKey(props.by));
  const mark = () => nameOf('agent', props.by).slice(0, 1).toUpperCase();
  return (
    <View class="items-center justify-center" style={{ width: props.size, height: props.size }}>
      <Canvas
        style={{ position: 'absolute', left: 0, top: 0, width: props.size, height: props.size }}
        draw={(cx, size) => {
          const p = PTS[look().shape];
          cx.clearRect(0, 0, size.width, size.height);
          cx.beginPath();
          cx.moveTo(p[0]! * size.width, p[1]! * size.height);
          for (let k = 2; k < p.length; k += 2) cx.lineTo(p[k]! * size.width, p[k + 1]! * size.height);
          cx.closePath();
          cx.fillStyle = token(`label-${look().label}-container`) as string;
          cx.fill();
        }}
      />
      {props.size >= 28 ? (
        <Text class={`text-(length:--type-label-medium) leading-(--type-label-medium-line) font-semibold ${LOOK[look().label].on}`}>{mark()}</Text>
      ) : (
        <Icon name="bot" size={12} tone={LOOK[look().label].onTone} />
      )}
    </View>
  );
}

/** Who said something, as a picture: `size` points across. */
export function WhoAvatar(props: { side: 'person' | 'agent'; by?: Who; size?: number }) {
  const size = () => props.size ?? 32;
  const me = () => !props.by?.user || props.by.user.id === account()?.id;
  return props.side === 'agent' ? (
    <ShapeAvatar by={props.by} size={size()} />
  ) : (
    <Avatar user={me() ? (account() ?? { name: props.by?.user?.name }) : { name: props.by?.user?.name }} size={size()} />
  );
}

/** Everyone in a thread, one key each, in the order they first spoke. */
export function peopleOf(said: readonly { side: 'person' | 'agent'; by?: Who }[]): { side: 'person' | 'agent'; by?: Who }[] {
  const seen = new Map<string, { side: 'person' | 'agent'; by?: Who }>();
  for (const s of said) {
    const key = s.side === 'agent' ? `a:${agentKey(s.by)}` : `p:${s.by?.user?.id ?? 'me'}`;
    if (!seen.has(key)) seen.set(key, s);
  }
  return [...seen.values()];
}

/** The people in a thread, their pictures overlapping, the first few and how many more. */
export function StackedAvatars(props: { people: { side: 'person' | 'agent'; by?: Who }[]; max?: number; testID?: string }) {
  const max = () => props.max ?? 3;
  const more = () => props.people.length - max();
  return (
    <View class="flex-row items-center" testID={props.testID}>
      {props.people.slice(0, max()).map((p, i) => (
        <View
          class="rounded-(--radius-full) bg-surface-container-highest p-(--space-1)"
          style={{ marginLeft: i ? -6 : 0 }}
          tooltip={<Hint>{nameOf(p.side, p.by)}</Hint>}
        >
          <WhoAvatar side={p.side} by={p.by} size={20} />
        </View>
      ))}
      {more() > 0 ? (
        <View class="h-6 min-w-6 items-center justify-center rounded-(--radius-full) bg-primary-container px-(--space-1)" style={{ marginLeft: -6 }}>
          <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) text-on-primary-container">+{more()}</Text>
        </View>
      ) : null}
    </View>
  );
}
