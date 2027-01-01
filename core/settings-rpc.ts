// What MOGA keeps for the person outside any project and Settings shows: the memory it may use, orchestration, usage
// analytics and feedback sharing, and the time spent on the start screen's card. The inputs the operation registry and
// the Studio's Hono client share for memory, set_memory, set_video_memory, caches, empty_caches, orchestration, set_orchestration, analytics, set_analytics,
// set_feedback_text, track, activity and record_activity, and what each answers.

/** Every usage event the app may record, in ops/analytics.ts EVENTS's order (test/settings-rpc.test.ts keeps them one). */
export const TRACKED = [
  'app_opened',
  'settings_opened',
  'operation_ran',
  'error_hit',
  'model_called',
  'agent_turn_finished',
  'agent_tool_used',
  'agent_asked',
  'feedback_given',
  'feedback_after',
  'fix_reviewed',
  'feedback_text',
  'feedback_shared',
  'preview_load_failed',
  'logs_exported',
  'editor_chosen',
] as const;
export type TrackedEvent = (typeof TRACKED)[number];

export const settingsInputs = {
  memory: { type: 'object', properties: {} },
  set_memory: { type: 'object', required: ['gib'], properties: { gib: { type: 'number', minimum: 0, maximum: 256, description: 'GiB, or 0 for automatic' } } },
  set_video_memory: {
    type: 'object',
    required: ['gib'],
    properties: { gib: { type: 'number', minimum: 0, maximum: 256, description: 'GiB, or 0 for all the GPU has' } },
  },
  caches: { type: 'object', properties: {} },
  empty_caches: {
    type: 'object',
    properties: { project: { type: 'string', description: "A project's folder, as `caches` names it; without it, every project's" } },
  },
  orchestration: { type: 'object', properties: {} },
  set_orchestration: {
    type: 'object',
    properties: {
      on: { type: 'boolean' },
      same: { type: 'boolean' },
      engine: { enum: ['deepseek', 'api', 'claude', 'codex'] },
      model: { type: 'string' },
      provider: { type: 'string' },
      thinking: { enum: ['default', 'off', 'low', 'medium', 'high'] },
    },
  },
  analytics: { type: 'object', properties: {} },
  set_analytics: { type: 'object', required: ['enabled'], properties: { enabled: { type: 'boolean' } } },
  set_feedback_text: {
    type: 'object',
    required: ['enabled'],
    properties: {
      enabled: { type: 'boolean' },
      session: { type: 'boolean', description: 'Also share the conversation before each piece of feedback' },
      screenshot: { type: 'boolean', description: 'Also share the frame it was given on, with what was framed boxed' },
    },
  },
  track: {
    type: 'object',
    required: ['event'],
    properties: { event: { enum: TRACKED }, props: { type: 'object' } },
  },
  activity: {
    type: 'object',
    properties: { weeks: { type: 'integer', minimum: 1, maximum: 53, default: 26, description: 'How many weeks of squares' } },
  },
  record_activity: {
    type: 'object',
    required: ['seconds'],
    properties: {
      seconds: { type: 'number', exclusiveMinimum: 0, maximum: 14400 },
      project: { type: 'string', description: "The project's name" },
    },
  },
} as const;

/** The memory MOGA may use on this device, in GiB. */
export type MemoryState = {
  cap: number;
  machine: number;
  budget: number;
  available?: number;
  reserve: number;
  /** GiB the work of this process beside the engines borrows from, and what they hold now. */
  pool?: number;
  held?: number;
};
/** GiB every MOGA process on this device holds now, by what it is for; `spare`, a part of these, is given back when
 * something needs it. */
export type MemoryInUse = { preview: number; engines: number; rest: number; spare: number; total: number };
/** The memory of the GPU MOGA draws on, in GiB: the limit a person set (0: none), what the GPU has, what MOGA's processes
 * use of it now and the part of that kept for later. Only the limit where no process draws on a GPU with its own. */
export type VideoMemory = { cap: number; total?: number; in_use?: number; spare?: number };
/** How much an assignment's model thinks. */
export type Thinking = 'off' | 'low' | 'medium' | 'high';
/** Whether the Studio offers orchestrators, and the model their assignments answer with (none: the orchestrator's). */
export type Orchestration = {
  on?: boolean;
  assignments?: { engine?: 'deepseek' | 'api' | 'claude' | 'codex'; model?: string; provider?: string; thinking?: Thinking };
};
/** What goes with each piece of feedback shared with the MOGA team. */
export type Share = { session: boolean; screenshot: boolean };
/** Whether analytics can run in this build and the person's answer (null: not asked yet); feedbackText: their feedback
 * is shared (off unless they turn it on); shareAsked: whether they answered the question their first feedback brings. */
export type Analytics = {
  available: boolean;
  enabled: boolean | null;
  feedbackText: boolean;
  share: Share;
  shareAsked: boolean;
  events: string[];
};
/** What MOGA's disk caches hold on this device, in bytes: together, the most they may, by kind and by project (its
 * folder), the most first. */
export type CachesHeld = {
  bytes: number;
  most: number;
  kinds: Partial<Record<'footage' | 'baked' | 'pages' | 'frames' | 'covers' | 'strips', number>>;
  projects: { dir: string; bytes: number }[];
};
/** One day of the card: seconds spent editing and conversing, and tokens used. */
export type ActivityDay = { date: string; edit: number; chat: number; tokens: number };
type Week = { edit: number; chat: number; tokens: number; days: number };
/** The start screen's card: a day per square, the last 7 days against the 7 before, the streak and a greeting. */
export type ActivityReport = {
  days: ActivityDay[];
  week: Week;
  lastWeek: Week;
  streak: number;
  topProject: string | null;
  lastActive: string | null;
  greeting: { key: 'first' | 'away' | 'late' | 'tokens' | 'busy' | 'streak' | 'quiet' | 'morning' | 'afternoon' | 'evening'; n?: number };
};

export type SettingsResults = {
  memory: MemoryState & { in_use: MemoryInUse; video: VideoMemory };
  set_memory: MemoryState;
  set_video_memory: VideoMemory;
  caches: CachesHeld;
  empty_caches: CachesHeld & { freed: number };
  orchestration: Orchestration;
  set_orchestration: Orchestration;
  analytics: Analytics;
  set_analytics: Analytics;
  set_feedback_text: Analytics;
  /** Whether the event was taken (analytics on). */
  track: { taken: boolean };
  activity: ActivityReport;
  /** Whether the stretch was kept. */
  record_activity: { recorded: boolean };
};
