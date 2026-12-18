// A tour an agent writes on the spot (show_in_studio { tour }): a few steps, each pointing at one control of the Studio
// by its testID, with what the card says there. The Studio plays it with the onboarding's guide (studio/features/guide.tsx):
// the panel the control is in comes to the front, the window dims round it, the pointer goes there and, when the step
// says so, presses it or types into it through the control's own handlers. Shared by the operation, which checks a tour
// against the catalogue of what can be pointed at, and the Studio, which turns it into a guide.

/** What the pointer does at a step: rests on the control, presses it, or types `text` into it. */
export type TourDo = 'point' | 'press' | 'type';
export type TourStep = {
  /** The control's testID, as guide_targets lists it (a listed pattern's `*` filled in: `rail-library`). */
  target: string;
  /** The panel to bring to the front first; guide_targets knows each control's, so it is filled in when left out. */
  panel?: string;
  /** The step's name in the stepper, a few words. */
  title: string;
  /** What the card says while the pointer is there: one or two short sentences, in the person's language. */
  body: string;
  do?: TourDo;
  /** With `do: 'type'`. */
  text?: string;
};
export type Tour = { title: string; steps: TourStep[] };

export const TOUR_MAX_STEPS = 20;

/** The tour's JSON Schema, as show_in_studio takes it. */
export const TOUR_SCHEMA = {
  type: 'object',
  required: ['title', 'steps'],
  description:
    "A tour you write now, for what the person asked: each step points at one control of the Studio, by its testID from guide_targets, and says what it is for. The Studio brings the control's panel to the front, dims the window round it, moves its pointer there and shows the step's card; with do press or type the pointer works the control for real (the panel opens, the field fills), so a later step can point at what that shows. Write in the person's language, one idea per step, the order they would do it in.",
  properties: {
    title: { type: 'string', description: 'What the tour teaches, a few words.' },
    steps: {
      type: 'array',
      minItems: 1,
      maxItems: TOUR_MAX_STEPS,
      items: {
        type: 'object',
        required: ['target', 'title', 'body'],
        properties: {
          target: { type: 'string', description: 'A testID from guide_targets; for a listed pattern with *, the real id (rail-library).' },
          panel: { type: 'string', description: 'The panel to bring to the front; left out, the one guide_targets gives.' },
          title: { type: 'string', description: 'The step in a few words.' },
          body: { type: 'string', description: 'One or two short sentences the card says.' },
          do: { type: 'string', enum: ['point', 'press', 'type'], description: 'point (default) rests there; press presses it; type types text into it.' },
          text: { type: 'string', description: 'With do type: what is typed.' },
        },
      },
    },
  },
} as const;

/** A control's testID against a catalogue entry: the same, or matching its `*` pattern. */
export const matches = (pattern: string, id: string) =>
  pattern === id ||
  (pattern.includes('*') &&
    new RegExp(
      `^${pattern
        .split('*')
        .map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('[^]+')}$`,
    ).test(id));
