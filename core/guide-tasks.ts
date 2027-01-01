// The Studio's guides and their tasks, by id: the onboarding (studio/features/guides.ts) and each panel's own
// (studio/features/panel-guides.ts), which take their ids from here, so `show_in_studio { guide, task }` offers an
// agent only what the Studio plays.
export const GUIDE_TASKS = {
  onboarding: ['agent', 'pick', 'comment', 'hand', 'chat', 'time', 'tabs', 'panels'],
  library: ['find', 'filter', 'pick', 'bring'],
  preview: ['scrub', 'pick', 'nearby', 'circle'],
  chat: ['write', 'mention', 'model'],
  exports: ['start', 'queue'],
} as const;

export type GuideId = keyof typeof GUIDE_TASKS;
export type TaskId<G extends GuideId> = (typeof GUIDE_TASKS)[G][number];
