// An M3 switch on nsh/base Switch: a setting that is on or off and takes effect at once. Tonal, with no outline (the
// Studio draws no lines): off is a container-highest track with an outline-coloured thumb, on a primary track with an
// on-primary thumb that slides to the end.
import { Switch as BaseSwitch } from 'nsh/base';

export function Switch(props: { checked: boolean; onChange: (on: boolean) => void; label: string; disabled?: boolean; testID?: string }) {
  return (
    <BaseSwitch
      checked={props.checked}
      disabled={props.disabled}
      onChange={({ checked }) => props.onChange(checked)}
      accessibilityLabel={props.label}
      testID={props.testID}
      class="self-start disabled:opacity-50"
      trackClass="h-8 w-13 justify-center rounded-(--radius-full) bg-surface-container-highest p-(--space-1) transition-colors checked:bg-primary"
      thumbClass="size-6 rounded-(--radius-full) bg-outline transition-transform checked:translate-x-5 checked:bg-primary-foreground"
    />
  );
}
