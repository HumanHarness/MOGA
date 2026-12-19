// A tour an agent wrote on the spot (show_in_studio { tour }, core/tour-rpc.ts), as a guide the onboarding's player plays
// (guide.tsx): one task per step, its one beat pointing at, pressing or typing into the step's control, with the step's
// panel in front first. The operation has already checked every control exists and filled in its panel; a control that
// still does not show here (a panel closed, a row not there in this project) is passed over as any beat's is.
// What the tour types is only to show the field: each field gets back what it held before once its step is over.
import type { Tour } from '../../core/tour-rpc.ts';
import { spots } from '../ui/spot';
import type { Beat, Guide, Task } from './guides';

export function tourGuide(tour: Tour): Guide {
  /** What each field a step types into held as the tour began ('' for one not on screen then). */
  const held = new Map<string, string>();
  return {
    id: 'agent-tour',
    title: tour.title,
    tour: true,
    enter: () => {
      for (const s of tour.steps) if (s.do === 'type') held.set(s.target, spots().get(s.target)?.value?.() ?? '');
    },
    tasks: tour.steps.map((s, i): Task => {
      const at = { target: s.target, say: s.body, ...(s.panel ? { open: s.panel } : {}) };
      const beat: Beat = s.do === 'press' ? { do: 'press', ...at } : s.do === 'type' ? { do: 'type', ...at, text: s.text ?? '' } : { do: 'point', ...at };
      return {
        id: `step-${i + 1}`,
        title: s.title,
        why: s.body,
        demo: [beat],
        ...(s.do === 'type'
          ? {
              reset: () =>
                spots()
                  .get(s.target)
                  ?.type?.(held.get(s.target) ?? ''),
            }
          : {}),
      };
    }),
  };
}
