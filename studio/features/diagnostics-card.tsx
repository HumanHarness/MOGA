// One card of Settings › Diagnostics: a title, a line on what it is for, an action at its side, and what it shows.
import { Text, View, type JSX } from 'nsh';

const SMALL = 'text-(length:--type-body-small) leading-(--type-body-small-line)';

export function Card(props: { title: string; body: string; action?: JSX.Element; children?: JSX.Element; testID?: string }) {
  return (
    <View class="gap-(--space-3) rounded-(--radius-lg) bg-card p-(--space-5)" testID={props.testID}>
      <View class="flex-row items-start gap-(--space-3)">
        <View class="flex-1 gap-(--space-1)">
          <Text class="text-(length:--type-title-small) leading-(--type-title-small-line) font-medium text-foreground">{props.title}</Text>
          <Text class={`${SMALL} text-muted-foreground`}>{props.body}</Text>
        </View>
        {props.action}
      </View>
      {props.children}
    </View>
  );
}
