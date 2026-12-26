// The timeline panel's header while its tab compares (timeline-compare.tsx): how many layers or clips the change
// changed, added, removed and only moved along, each pressed to leave that kind out; 只看改动; the changes one by one,
// played over and over; and how old places are drawn.
import { Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { HeaderGroup } from '../panels';
import { playing } from '../store';
import { IconButton } from '../ui/button';
import { Chip } from '../ui/chip';
import { Segmented } from '../ui/tabs';
import { MARK_KINDS } from './compare-marks';
import { KIND_ICON, KIND_LOOK, kindName } from './compare-mark-words';
import { compareState, timelineCompares } from './compare-rows';
import {
  drawing,
  hiddenKinds,
  inOrder,
  kindCounts,
  look,
  looked,
  lookedMark,
  loopLooked,
  onlyChanges,
  setDrawing,
  stepChange,
  toggled,
} from './compare-timeline';

const ready = () => timelineCompares() && compareState() === 'ready';

function Counts() {
  const kinds = () => MARK_KINDS.filter((k) => kindCounts()[k]);
  return (
    <View class="flex-row items-center gap-(--space-1)" testID="timeline-compare-counts">
      <If
        when={kinds().length}
        else={<Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('compare.no_changes')}</Text>}
      >
        {kinds().map((k) => (
          <Chip
            label={kindName(k)}
            count={String(kindCounts()[k])}
            icon={KIND_ICON[k]}
            ink={KIND_LOOK[k] ? `label-${KIND_LOOK[k]}` : undefined}
            size="sm"
            selected={!hiddenKinds().has(k)}
            selectedTone="raised"
            hint={hiddenKinds().has(k) ? tr('compare.show_kind', { kind: kindName(k) }) : tr('compare.hide_kind', { kind: kindName(k) })}
            onPress={() => hiddenKinds.set(toggled(hiddenKinds(), k))}
            testID={`timeline-compare-count-${k}`}
          />
        ))}
      </If>
    </View>
  );
}

function Stepper() {
  const at = () => inOrder().findIndex((m) => m.id === looked());
  return (
    <View class="flex-row items-center" testID="timeline-compare-stepper">
      <IconButton
        icon="chevron-left"
        label={tr('compare.prev_change')}
        size="sm"
        disabled={!inOrder().length}
        onPress={() => stepChange(-1)}
        testID="timeline-compare-prev"
      />
      <Text
        class="min-w-10 text-center tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-foreground"
        testID="timeline-compare-at"
      >
        {`${at() < 0 ? '–' : at() + 1} / ${inOrder().length}`}
      </Text>
      <IconButton
        icon="chevron-right"
        label={tr('compare.next_change')}
        size="sm"
        disabled={!inOrder().length}
        onPress={() => stepChange(1)}
        testID="timeline-compare-next"
      />
      <IconButton
        icon="repeat"
        label={tr('compare.loop')}
        size="sm"
        selected={loopLooked()}
        onPress={() => {
          loopLooked.set(!loopLooked());
          if (!loopLooked()) return;
          const m = lookedMark();
          playing.set(true);
          if (m?.kind) look(m);
          else stepChange(1);
        }}
        testID="timeline-compare-loop"
      />
    </View>
  );
}

export const compareHeader: HeaderGroup[] = [
  { leading: true, priority: 5, when: ready, render: () => <Counts /> },
  {
    priority: 3,
    when: ready,
    render: () => (
      <Chip
        label={tr('compare.only')}
        icon="list-filter"
        size="sm"
        selected={onlyChanges()}
        onPress={() => onlyChanges.set(!onlyChanges())}
        testID="timeline-compare-only"
      />
    ),
  },
  { priority: 4, when: ready, render: () => <Stepper /> },
  {
    priority: 2,
    when: ready,
    render: () => (
      <Segmented
        value={drawing()}
        items={[
          { value: 'one', label: tr('compare.one_row'), icon: 'rectangle-horizontal' },
          { value: 'two', label: tr('compare.two_rows'), icon: 'rows-2' },
        ]}
        onChange={setDrawing}
        compact
        testID="timeline-compare-drawing"
      />
    ),
  },
];
