// Who else is on a row of a list (docs/decisions/studio.md#presence): small faces at the end of an element's row for the
// others who picked it or are changing it, and on a composition's tab for the others who have it in front. While one
// of them edits, a "在改" tag goes with an element's faces, so a change about to land is seen before it does. Faded or away
// participants are left out: a list shows only who is there now.
import { Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Face, others, type Participant } from './presence';

/** How many faces a row shows before a +n. */
const SHOWN = 3;
/** A face's size in a row (px), and how far each one tucks under the one before. */
const SIZE = 14;
const TUCK = -4;

/** The others on a composition, whoever has it in front and is not away. */
export const othersOn = (composition: string): Participant[] => others().filter((p) => p.state !== 'away' && p.where?.composition === composition);

/** The others on a row of a composition's elements: the ones who picked or are changing an element `on` counts as the
 * row's (the element itself, or one inside the group it is). */
export const othersAt = (composition: string, on: (element: string) => boolean): Participant[] =>
  othersOn(composition).filter((p) => p.where?.elements?.some(on));

/** A row's faces, and an 在改 tag while one of them edits (unless `bare`: a tab's name keeps the room, and the ring on
 * the face says it); nothing when no one is there. */
export function RowFaces(props: { who: Participant[]; bare?: boolean; testID: string }) {
  const shown = () => props.who.slice(0, SHOWN);
  const more = () => Math.max(0, props.who.length - SHOWN);
  const editing = () => props.who.some((p) => p.state === 'editing');
  return (
    <If when={props.who.length}>
      <View
        class="shrink-0 flex-row items-center gap-(--space-1) px-(--space-1)"
        accessibilityLabel={props.who.map((p) => p.name).join(', ')}
        testID={props.testID}
      >
        <If when={editing() && !props.bare}>
          <View class="rounded-(--radius-full) bg-primary-container px-(--space-2)" testID={`${props.testID}-editing`}>
            <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) text-on-primary-container">{tr('presence.state_editing')}</Text>
          </View>
        </If>
        <View class="flex-row items-center">
          {shown().map((p, i) => (
            <View style={{ marginLeft: i ? TUCK : 0 }}>{Face({ p, size: SIZE })}</View>
          ))}
        </View>
        <If when={more()}>
          <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) tabular-nums text-muted-foreground">{`+${more()}`}</Text>
        </If>
      </View>
    </If>
  );
}
