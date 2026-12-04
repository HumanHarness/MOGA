// Containers: a pane section, an empty state, a status dot, a picture over its blurred placeholder.
import { Image, Text, View, type JSX } from 'nsh';
import { Icon, type IconName } from './icon';
import { FADE_MS, placeholderUrl } from './placeholder';
import { viewable } from '../in-app';

/** A picture that shows its blurred placeholder (a ThumbHash) at once and fades in over it once loaded. */
export function Picture(props: { src: string; placeholder?: string; class: string; testID?: string }) {
  return <Image src={viewable(props.src)} placeholder={placeholderUrl(props.placeholder)} fadeDuration={FADE_MS} class={props.class} testID={props.testID} />;
}

export function Empty(props: { icon: IconName; title: string; body?: string }) {
  return (
    <View class="flex-1 items-center justify-center gap-(--space-3) p-(--space-8)">
      <View class="h-12 w-12 items-center justify-center rounded-(--radius-full) bg-muted">
        <Icon name={props.icon} size={24} tone="muted-foreground" />
      </View>
      <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{props.title}</Text>
      {props.body ? <Text class="text-center text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{props.body}</Text> : null}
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
    <View class="h-9 flex-row items-center justify-between px-(--space-5)">
      <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) font-medium text-muted-foreground">{props.title}</Text>
      {props.trailing ?? null}
    </View>
  );
}
