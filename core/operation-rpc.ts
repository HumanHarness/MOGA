import { mappingInput } from './mapping-input.ts';
import type { PageLook } from './colour-interpretations.ts';
import {
  elementsAtInput,
  timelineInput,
  type TimelineResult,
  type CompositionUse,
  timeFields,
  type VisibleFrame,
  type VisibleStretch,
  type FrameTime,
  type FrameTimes,
  type TimeStretch,
} from './timeline-rpc.ts';
import { projectCoverInputs, type ProjectCover, type SetCover } from './project-cover-rpc.ts';
import type { PageDomains } from './page-domains.ts';
import { projectColourInputs, type ProjectColourResults } from './project-colour-rpc.ts';
import { fileImportInputs, type FileSource, type ImportedFile } from './file-import-rpc.ts';
import { downloadInputs } from './download-rpc.ts';
import { elementSearchInput, type ElementHit } from './element-search.ts';
import type { Commit, ListedCommit } from './history.ts';
import { changeInputs, historyInputs, type ChangeRange, type RestoreTarget, type ReviewDecision } from './change-rpc.ts';
import type { Accepted, Batch, Changes, RolledBack } from './change-review.ts';
import { exampleInputs, type MarkTarget } from './example-rpc.ts';
import type { Download, FetchedMedia, PendingMedia, CodebaseSummary, ExampleSummary, JudgedExample, Media, MediaState, Reference } from './library.ts';
import { libraryInputs, type LibraryResults } from './library-rpc.ts';
// JSON operations shared by the registry and the Studio's Hono client. Runtime validation stays in registry.run.
import type { ProjectEntry, ProjectInfo } from './project-info.ts';
import { missingMediaInputs, type MissingMediaResults } from './missing-media-rpc.ts';
import { applyTakeInput, type AppliedTake } from './performance-rpc.ts';
import { curvePresetInputs, type CurvePresetResults } from './curve-preset-rpc.ts';
import { extensionInputs, type ExtensionResults } from './extension-rpc.ts';
import { panelInputs, type PanelResults } from './panel-rpc.ts';
import { proxyInputs, type ProxyResults } from './proxy-rpc.ts';
import { transcriptInputs, type TranscriptResults } from './transcript-rpc.ts';
import { waveformInputs, type WaveformResults } from './waveform-rpc.ts';
import { renderInputs, type RenderResults } from './render-rpc.ts';
import { accountInputs, type AccountResults } from './account-rpc.ts';
import { betaInputs, type BetaResults } from './beta-rpc.ts';
import { cloudInputs, type CloudResults } from './cloud-rpc.ts';
import { shareInputs, type ShareResults } from './share-rpc.ts';
import { cloudRenderInputs, type CloudRenderResults } from './cloud-renders-rpc.ts';
import { usageInputs, type UsageResults } from './usage-rpc.ts';
import { orgInputs, type OrgResults } from './org-rpc.ts';
import { billingInputs, type BillingResults } from './billing-rpc.ts';
import { marketInputs, type MarketResults } from './market-rpc.ts';
import { publishInputs, type PublishResults } from './publish-rpc.ts';
import { exportInputs, type ExportResults } from './export-rpc.ts';
import { diagnosticsInputs, type DiagnosticsResults } from './diagnostics-rpc.ts';
import { compositionInputs, type CompositionResults } from './composition-rpc.ts';
import { loudnessInputs, type LoudnessResults } from './loudness-rpc.ts';
import { editInputs, type EditResults } from './edit-rpc.ts';
import { frameInputs, type FrameResults } from './frame-rpc.ts';
import { chatStoreInputs, type ChatStoreResults } from './chat-rpc.ts';
import { chatTurnInputs, type ChatTurnResults } from './chat-turn-rpc.ts';
import { modelInputs, type ModelResults } from './model-rpc.ts';
import { settingsInputs, type SettingsResults } from './settings-rpc.ts';
import { timelineEditInputs, type TimelineEditResults } from './timeline-edit-rpc.ts';
import type { FromSchema } from 'json-schema-to-ts';
import type { Hono } from 'hono';
import type { ElementParams } from './params.ts';
export type { ElementParams } from './params.ts';
import { noteInputs, type AddNoteTarget, type ListedNote, type NoteTarget, type NoteThreadOperation } from './note-rpc.ts';
import { TOKEN_TYPES, type Doc, type Note } from './types.ts';
import type { ErrorCode } from './error-code.ts';

/** set_param's fit argument. */
const FIT_INPUT = {
  type: 'object',
  description: "Smooth a run of a number's keyframes into fewer: count (or tolerance) of them kept, each curve a fitted speed curve",
  properties: {
    from: { type: 'number', description: "The run's first keyframe (seconds from the element's start, may be negative); default the first" },
    to: { type: 'number', description: "The run's last keyframe (seconds from the element's start, may be negative); default the last" },
    count: { type: 'integer', minimum: 2, description: 'How many keyframes the run keeps, its first and last included (default 3)' },
    tolerance: { type: 'number', exclusiveMinimum: 0, description: "Instead of count: as few as keep within this much of the old motion (the value's unit)" },
    smooth: { type: 'boolean', description: 'false: the speed may change at a kept keyframe (a closer fit, a kink there). Default true' },
  },
} as const;

const { composition } = timeFields;
const empty = { type: 'object', properties: {} } as const;
/** Closing a project wherever it is open before it is deleted, moved or taken off the list. */
export const CLOSE_PROJECT = {
  type: 'boolean',
  default: false,
  description:
    'Close it first wherever it is open: stop the AI answering in it (as the stop button does) and let go of what serves it (its live updates, folder watches and renderer), so a Studio window on it goes back to the start screen or closes. Never the project an agent itself works in.',
} as const;

/** open_pack's input: a packed project or a package, by its bytes or where it is. */
export const OPEN_PACK_INPUT = {
  type: 'object',
  properties: {
    data: { type: 'string', description: 'The file, base64' },
    path: { type: 'string' },
    name: { type: 'string', maxLength: 80 },
    url: {
      type: 'string',
      description:
        "Where it is on the web. Alone (no data or path), it is downloaded from there: a .moga file on a server that sends parts of files opens once its documents are in, and its large media come after it (fetch_media); a package is downloaded whole. With data, a package's record keeps it.",
    },
    builds: { type: 'object', description: "A package: its components' modules by tag (the Hub's live preview has them)" },
  },
} as const;

export type SourceUse = { composition: string; element: string; node?: string };

export const rpcInputs = {
  list_branches: {
    type: 'object',
    additionalProperties: false,
    properties: { composition: { type: 'string', minLength: 1, description: 'Limit results to edits affecting this TSX composition.' } },
  },
  adopt_branch: {
    type: 'object',
    additionalProperties: false,
    required: ['branch', 'expected', 'composition'],
    properties: {
      branch: { type: 'string', minLength: 1, maxLength: 120 },
      expected: { type: 'string', minLength: 1, description: 'Full branch version the person just reviewed.' },
      composition: { type: 'string', minLength: 1 },
    },
  },
  ...projectCoverInputs,
  ...projectColourInputs,
  ...fileImportInputs,
  ...downloadInputs,
  apply_take: applyTakeInput,
  ...curvePresetInputs,
  ...extensionInputs,
  ...panelInputs,
  ...renderInputs,
  ...proxyInputs,
  ...transcriptInputs,
  ...waveformInputs,
  ...accountInputs,
  ...betaInputs,
  ...cloudInputs,
  ...shareInputs,
  ...cloudRenderInputs,
  ...usageInputs,
  ...orgInputs,
  ...billingInputs,
  ...marketInputs,
  ...publishInputs,
  ...exportInputs,
  ...diagnosticsInputs,
  ...compositionInputs,
  ...loudnessInputs,
  ...editInputs,
  ...frameInputs,
  ...chatStoreInputs,
  ...chatTurnInputs,
  ...modelInputs,
  ...settingsInputs,
  ...missingMediaInputs,
  ...changeInputs,
  ...historyInputs,
  ...libraryInputs,
  ...exampleInputs,
  ...noteInputs,
  ...timelineEditInputs,
  search: elementSearchInput,
  elements_at: elementsAtInput,
  timeline: timelineInput,
  used_in: {
    type: 'object',
    required: ['composition'],
    properties: {
      composition,
      t: { type: 'number', minimum: 0, description: 'A time in this composition (s): each row gives where it plays there' },
    },
  },
  set_param: {
    type: 'object',
    required: ['composition', 'element'],
    properties: {
      composition,
      element: { type: 'string', description: 'The element id or name' },
      name: { type: 'string', description: 'The value by the name its page or component reads it (element_params name)' },
      names: { type: 'array', items: { type: 'string' }, minItems: 1, description: 'With t and to: several values, their keyframes at t moved together' },
      value: { description: 'Its value: a number, a colour (a token like "{md.sys.color.primary}" or #hex), true or false, a text or one of its options' },
      t: {
        type: 'number',
        description: "A moment, seconds from the element's start (may be negative or past end, as in After Effects): set the keyframe there",
      },
      remove: { type: 'boolean', description: 'With t: take the keyframe at t away' },
      to: { type: 'number', description: "With t: move the keyframe at t to this moment (seconds from the element's start, may be negative or past end)" },
      ease: {
        description:
          'With t (or ts): the curve into the keyframe: [x1, y1, x2, y2], "linear", a spring token, { bounce, dur }, a named curve ("outBack(1.7)") or an ease token',
      },
      split: { type: 'boolean', description: 'With t and no value: add a keyframe at t holding the value there, the motion unchanged' },
      ts: {
        type: 'array',
        items: { type: 'number' },
        minItems: 1,
        description: "With ease: several keyframes' moments (seconds from the element's start), each eased the same, in one change",
      },
      fit: FIT_INPUT,
    },
  },
  undo: empty,
  redo: empty,
  info: empty,
  list_examples: {
    type: 'object',
    properties: {
      verdict: { enum: ['good', 'bad'], description: 'Only good or only bad ones' },
      composition: timeFields.composition,
      reference: timeFields.reference,
      open: { type: 'boolean', description: 'Only open lessons' },
    },
  },
  list_fonts: empty,
  add_font: {
    type: 'object',
    properties: { family: { type: 'string', description: 'The family name as this machine lists it (list_fonts system)' } },
    required: ['family'],
  },
  list_tokens: {
    type: 'object',
    properties: {
      type: { type: 'string', description: 'Filter by $type, e.g. color, spring, dimension' },
      seed: { type: 'string', description: 'Colour seed, e.g. classic-blue, mist-purple, forest-green, warm-amber (default classic-blue)' },
      variant: { type: 'string', description: 'Scheme variant: tonal-spot, vibrant, expressive, fidelity (default tonal-spot)' },
      composition: {
        type: 'string',
        description: "The scheme of this composition (its meta.seed, meta.variant and the taste's): value is then the colour in its theme (meta.theme)",
      },
    },
  },
  put_token: {
    type: 'object',
    required: ['ref'],
    properties: {
      ref: { type: 'string', description: 'Its name as used, {brand.red}: words of letters, digits, - and _ joined by dots' },
      type: {
        enum: TOKEN_TYPES,
        description: 'For a new token: color, dimension (px), number, fontFamily, duration (ms), spring, cubicBezier, curve or transition (eases)',
      },
      value: { description: 'The value: #d93025, 96, "Inter", 300, { stiffness, damping }, [x1, y1, x2, y2], { curve: "outQuart", dur: 1.4 }, a ref' },
      dark: { description: "A colour's value in the dark theme" },
      description: { type: 'string', description: 'A line on what it is for' },
      name: {
        type: 'string',
        description: 'Its name as people call it, shown in place of the id (品牌红, Brand red), as a Figma variable has; "" takes it away',
      },
    },
  },
  delete_token: {
    type: 'object',
    required: ['ref'],
    properties: {
      ref: { type: 'string', description: 'The token, {brand.red}' },
      replace: { type: 'string', description: 'The token to use in its place, {brand.blue}' },
    },
  },
  import_tokens: {
    type: 'object',
    required: ['project'],
    properties: {
      project: { type: 'string', pattern: '^p[0-9a-f]{10}$' },
      refs: { type: 'array', items: { type: 'string' }, description: 'The tokens to copy, {brand.red}; default: all of its own' },
      conflicts: { enum: ['replace', 'copy'] },
    },
  },
  link_codebase: {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'Absolute path of the folder' },
      name: { type: 'string', description: 'What @ calls it (default: the name of the folder)' },
      files: {
        type: 'array',
        minItems: 1,
        description:
          "Instead of path, the folder's source files (where MOGA cannot read the picker's folder, as in a browser): each by its path in the folder and its bytes in base64; name is the folder's",
        items: {
          type: 'object',
          required: ['path', 'data'],
          properties: { path: { type: 'string', minLength: 1 }, data: { type: 'string' } },
        },
      },
    },
  },
  list_codebases: empty,
  source_uses: {
    type: 'object',
    required: ['path'],
    properties: { path: { type: 'string', minLength: 1, description: 'Project media path or media id.' } },
  },
  cached_frames: {
    type: 'object',
    required: ['names'],
    properties: { names: { type: 'array', maxItems: 256, items: { type: 'string', pattern: '^[0-9a-f]{32}\\.rgba\\.z$' } } },
  },
  media_state: {
    type: 'object',
    properties: {
      composition: { type: 'string', description: 'The media this composition uses' },
      path: { type: 'string', description: 'One file (media/…)' },
    },
  },
  list_media: empty,
  list_references: empty,
  project_settings: {
    type: 'object',
    properties: { name: { type: 'string', minLength: 1, maxLength: 80 }, about: { type: 'string', maxLength: 2000 } },
  },
  page_domains: {
    type: 'object',
    properties: {
      add: { type: 'array', maxItems: 50, items: { type: 'string', minLength: 1, maxLength: 253 }, description: 'Domains to let pages read from' },
      remove: { type: 'array', maxItems: 50, items: { type: 'string', minLength: 1, maxLength: 253 }, description: 'Domains to take off the list' },
    },
  },
  page_domains_seen: {
    type: 'object',
    required: ['domains'],
    properties: { domains: { type: 'array', maxItems: 50, items: { type: 'string', maxLength: 253 }, description: 'The domains the person was shown' } },
  },
  rename_project: {
    type: 'object',
    required: ['id', 'name'],
    properties: { id: { type: 'string', pattern: '^p[0-9a-f]{10}$' }, name: { type: 'string', minLength: 1, maxLength: 80 } },
  },
  duplicate_project: {
    type: 'object',
    required: ['id', 'name'],
    properties: { id: { type: 'string', pattern: '^p[0-9a-f]{10}$' }, name: { type: 'string', minLength: 1, maxLength: 80 } },
  },
  move_project: {
    type: 'object',
    required: ['id', 'folder'],
    properties: {
      id: { type: 'string', pattern: '^p[0-9a-f]{10}$' },
      folder: { type: 'string', description: 'Absolute path of the folder to move it into' },
      close: CLOSE_PROJECT,
    },
  },
  forget_project: { type: 'object', required: ['id'], properties: { id: { type: 'string', pattern: '^p[0-9a-f]{10}$' }, close: CLOSE_PROJECT } },
  delete_project: {
    type: 'object',
    required: ['id'],
    properties: {
      id: { type: 'string', pattern: '^p[0-9a-f]{10}$' },
      trash: { type: 'boolean', default: true, description: "Move it to the computer's Trash (default); false deletes it for good" },
      close: CLOSE_PROJECT,
    },
  },
  new_project: {
    type: 'object',
    required: ['name'],
    properties: {
      name: { type: 'string', minLength: 1, maxLength: 80, description: 'Project name' },
      dir: { type: 'string', description: 'Folder to make it in (default: one named after it in the MOGA home)' },
      lang: {
        type: 'string',
        description: "The person's language: zh (and zh-Hant) titles the main composition in Chinese, anything else in English. Default en.",
      },
    },
  },
  open_pack: OPEN_PACK_INPUT,
  export_project: { type: 'object', properties: { to: { type: 'string', description: 'The folder to put it in (default: the first indexed folder)' } } },
  reveal: { type: 'object', required: ['path'], properties: { path: { type: 'string', minLength: 1 } } },
  list_projects: empty,
  working_projects: empty,
  open_sample: {
    type: 'object',
    properties: {
      dir: { type: 'string', description: 'A folder not there yet to put the copy in (default: one in the MOGA home)' },
      lang: { type: 'string', description: "The person's language: zh (and zh-Hant) opens the Chinese sample, anything else the English one. Default en." },
    },
  },
  open_project: { type: 'object', required: ['dir'], properties: { dir: { type: 'string' } } },
  indexed_folders: empty,
  index_folder: {
    type: 'object',
    required: ['dir'],
    properties: {
      dir: { type: 'string', description: 'Absolute path of the folder' },
      remove: { type: 'boolean', default: false, description: 'Stop indexing dir instead' },
    },
  },
  element_params: {
    type: 'object',
    required: ['composition', 'element'],
    properties: {
      proposeMapping: {
        ...mappingInput,
        description: 'Preview a TSX mapping without writing. Include expected for a reviewable Studio proposal. ' + mappingInput.description,
      },
      composition,
      element: { type: 'string', description: 'The element id or name' },
      t: { type: 'number', description: "A moment, seconds from the element's start (may be negative or past end): answer each value there too (now)" },
      stops: { type: 'boolean', description: 'false: leave out every stop and the keys (with t, just each value there: a small answer for a long baked path)' },
    },
  },
} as const;

export type RpcResults = CurvePresetResults &
  ExtensionResults &
  PanelResults &
  ProjectColourResults &
  TimelineEditResults &
  RenderResults &
  ProxyResults &
  TranscriptResults &
  WaveformResults &
  AccountResults &
  BetaResults &
  CloudResults &
  ShareResults &
  CloudRenderResults &
  UsageResults &
  OrgResults &
  BillingResults &
  MarketResults &
  PublishResults &
  ExportResults &
  DiagnosticsResults &
  CompositionResults &
  LoudnessResults &
  EditResults &
  FrameResults &
  ChatStoreResults &
  ChatTurnResults &
  ModelResults &
  SettingsResults &
  MissingMediaResults &
  LibraryResults &
  Record<NoteThreadOperation, Note> & {
    project_settings: { name: string; about: string; lang: string; dir: string };
    page_domains: PageDomains;
    page_domains_seen: PageDomains;
    rename_project: ProjectEntry;
    new_project: ProjectEntry & { composition: string };
    open_pack: ProjectEntry & { later?: number };
    export_project: ProjectEntry;
    reveal: { path: string };
    duplicate_project: ProjectEntry;
    move_project: ProjectEntry & { was: string };
    forget_project: { id: string };
    delete_project: ProjectEntry & { trashed: boolean };
    project_cover: ProjectCover;
    set_cover: ProjectCover;
    import_file: ImportedFile;
    interpret_media: { media: string; path: string; colour: string | null; name?: string };
    colour_hint: {
      media: string;
      path: string;
      looksLog: boolean;
      why: string;
      measured: { black: number; white: number; chroma: number; flat: number; samples: number };
      colour?: string;
      maker?: string;
      candidates: string[];
    };
    media_look: PageLook | null;
    upload_part: { upload: string; bytes: number };
    list_branches: { branches: { branch: string; base: string; head: string; paths: string[] }[] };
    adopt_branch: { branch: string; head: string; paths: string[] };
    history: ListedCommit[];
    snapshot: Commit;
    undo: Pick<Commit, 'id' | 'message' | 'undoes'>;
    redo: Pick<Commit, 'id' | 'message' | 'redoes'>;
    restore: { to: string | null; files: string[] } & ({ composition: string; element: string } | { composition?: never; element?: never });
    restore_whole: { files: string[] };
    revert: { id: string | null; message: string; reverts: string; files: string[] };
    changes: Changes;
    pending_changes: Batch[];
    review_change: Accepted | RolledBack;
    search: ElementHit[];
    timeline: TimelineResult;
    used_in: CompositionUse[];
    elements_at: VisibleFrame | VisibleFrame[] | VisibleStretch;
    apply_take: AppliedTake;
    element_params: ElementParams;
    /** a TSX composition: the file written, the element and the values set */
    set_param: (Doc & { fitted?: number; missed_by?: number }) | { path: string; element: string; names: string[] };
    fetch_media: FetchedMedia[] | PendingMedia[];
    downloads: Download[] | Download;
    source_uses: SourceUse[];
    cached_frames: string[];
    media_state: MediaState[];
    info: ProjectInfo;
    list_feedback_tags: string[];
    list_notes: ListedNote[];
    add_note: Note;
    feedback_state: { waiting: { client?: string }[]; read: string[] };
    hand_feedback: { handed: number; ids: string[] };
    edit_held_note: { id: string };
    mark_example: Omit<JudgedExample, 'snapshot' | 'address'>;
    remove_example: { removed: string };
    list_examples: ExampleSummary[];
    put_token: { token: string; uses: number };
    delete_token: { deleted: string; replaced: number; with?: string };
    import_tokens: {
      imported: { ref: string; as?: string }[];
      shared: string[];
      conflicts: { ref: string; mine: unknown; theirs: unknown }[];
    };
    list_fonts: { bundled: string[]; project: string[]; system: string[] };
    add_font: { family: string; files: string[] };
    list_tokens: {
      ref: string;
      type?: string;
      value: unknown;
      dark?: unknown;
      light?: unknown;
      own: boolean;
      kit?: true;
      uses: number;
      description?: string;
      name?: string;
      settle?: number;
      feel?: { bounce: number; dur: number };
    }[];
    link_codebase: CodebaseSummary;
    list_codebases: CodebaseSummary[];
    list_media: Media[];
    list_references: (Reference & { good: string[]; bad: string[] })[];
    list_projects: (ProjectEntry & { working?: boolean })[];
    working_projects: { id: string; dir: string }[];
    open_sample: ProjectEntry & { films: string[] };
    open_project: ProjectEntry;
    indexed_folders: string[];
    index_folder: string[];
  };

export type RpcName = keyof typeof rpcInputs;
// Keep additional properties compatible over the wire. Studio authors use the declared property names.
type Inputs = {
  [K in RpcName]: keyof (typeof rpcInputs)[K]['properties'] extends never
    ? Record<string, never>
    : FromSchema<(typeof rpcInputs)[K] & { additionalProperties: false }, { keepDefaultedPropertiesOptional: true }> &
        (K extends
          | 'put_token'
          | 'delete_token'
          | 'import_tokens'
          | 'import_file'
          | 'relink_media'
          | 'link_codebase'
          | 'apply_take'
          | 'set_param'
          | 'restore'
          | 'adopt_branch'
          | 'add_note'
          | keyof typeof exampleInputs
          | NoteThreadOperation
          | Exclude<keyof LibraryResults, 'browse' | 'describe'>
          ? { message?: string; feedback?: string[]; basis?: string[] }
          : unknown);
};
type ElementTarget = { composition: string };
type TimelineTarget =
  | (ElementTarget & { reference?: never; media?: never })
  | (({ reference: string; media?: never } | { media: string; reference?: never }) & {
      composition?: never;
      element?: never;
      t?: never;
      to?: never;
    });
export type RpcInput<N extends RpcName> = Inputs[N] &
  // Studio reads version lists. The public operation also dispatches to pending_changes, show and changes.
  (N extends 'history' ? { pending?: never; all?: never; commit?: never; from?: never; to?: never } : unknown) &
  (N extends 'import_file' | 'relink_media' ? FileSource : unknown) &
  (N extends 'link_codebase' ? { path: string; files?: never } | { files: { path: string; data: string }[]; path?: never } : unknown) &
  (N extends 'set_cover' ? SetCover : unknown) &
  (N extends 'restore' ? RestoreTarget : unknown) &
  (N extends 'changes' ? ChangeRange : N extends 'review_change' ? ChangeRange & ReviewDecision & { message?: string } : unknown) &
  (N extends 'mark_example'
    ? MarkTarget & { note: string }
    : N extends 'timeline'
      ? TimelineTarget & ({ t?: never } | FrameTime | FrameTimes | TimeStretch)
      : N extends 'elements_at'
        ? ElementTarget & (FrameTime | FrameTimes | TimeStretch)
        : N extends 'list_notes'
          ? Partial<NoteTarget>
          : N extends 'add_note'
            ? AddNoteTarget
            : N extends NoteThreadOperation | 'feedback_state'
              ? NoteTarget
              : unknown);
export type Reply<T> =
  | { ok: false; applied: true; result: T; error: string; ref?: string; code?: never; args?: never }
  | { ok: true; result: T }
  | { ok: false; error: string; ref?: string; code?: ErrorCode; args?: Record<string, string> };
export type OperationsApp = Hono<
  {},
  {
    [N in RpcName as `/${N}`]: {
      $post: { input: { json: RpcInput<N> }; output: Reply<RpcResults[N]>; outputFormat: 'json'; status: 200 | 400 };
    };
  }
>;
