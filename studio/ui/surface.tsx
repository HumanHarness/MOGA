// Containers: a pane section, an empty state, a status dot.
import { Text, View, type JSX } from 'nsh';
import { Icon, type IconName } from './icon';

export function Empty(props: { icon: IconName; title: string; body?: string }) {
  return (
    <View class="flex-1 items-center justify-center gap-2 p-8">
      <View class="h-12 w-12 items-center justify-center rounded-(--radius-full) bg-muted">
        <Icon name={props.icon} size={24} tone="muted-foreground" />
      </View>
      <Text class="text-sm font-medium text-foreground">{props.title}</Text>
      {props.body ? <Text class="text-center text-xs text-muted-foreground">{props.body}</Text> : null}
    </View>
  );
}

export function Dot(props: { tone: 'good' | 'bad' | 'muted' | 'primary' }) {
  const bg =
    props.tone === 'good' ? 'bg-good-strong' : props.tone === 'bad' ? 'bg-destructive' : props.tone === 'primary' ? 'bg-primary' : 'bg-muted-foreground';
  return <View class={`h-2 w-2 rounded-(--radius-full) ${bg}`} />;
}

export function SectionTitle(props: { title: string; trailing?: JSX.Element }) {
  return (
    <View class="h-9 flex-row items-center justify-between px-4">
      <Text class="text-xs font-medium tracking-wide text-muted-foreground">{props.title}</Text>
      {props.trailing ?? null}
    </View>
  );
}
