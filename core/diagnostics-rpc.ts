// What a person needs when something went wrong, as Settings › Diagnostics shows it: the inputs the operation registry
// and the Studio's Hono client share for logs, export_logs, export_feedback and doctor, and what each answers.
import type { Entry } from './log.ts';

const LEVEL = { enum: ['debug', 'info', 'warn', 'error'] } as const;
const REF = { type: 'string', pattern: '^[Ee]-[0-9A-Fa-f]{4}$' } as const;
const VERSION = { type: 'string', description: "The app's version, as the app knows it" } as const;
const ENTRIES = { type: 'array', items: { type: 'object' }, maxItems: 5000, description: "The app's own log entries" } as const;
const TO = { type: 'string', minLength: 1, description: 'Destination folder for the export' } as const;

export const diagnosticsInputs = {
  logs: {
    type: 'object',
    properties: {
      ref: { ...REF, description: 'An error reference: that error and the steps of its call or turn' },
      level: { ...LEVEL, default: 'info' },
      hours: { type: 'number', minimum: 0, maximum: 168, default: 24 },
      limit: { type: 'integer', minimum: 1, maximum: 2000, default: 100 },
    },
  },
  export_logs: {
    type: 'object',
    properties: {
      ref: REF,
      level: { ...LEVEL, default: 'debug' },
      hours: { type: 'number', minimum: 0, maximum: 168, default: 24 },
      version: VERSION,
      entries: ENTRIES,
      chat: { type: 'string', pattern: '^c[a-z0-9]{4,24}$', description: 'A conversation to carry first, whether or not its steps are in the log' },
      conversations: { type: 'boolean', default: true, description: 'Carry the agent conversations (default true)' },
      to: TO,
      inline: { type: 'boolean', default: false, description: "Also return the file's contents (the web app saves them as a download)" },
    },
  },
  export_feedback: {
    type: 'object',
    properties: {
      hours: { type: 'number', minimum: 1, maximum: 168, default: 168, description: 'How many hours of the log to include' },
      version: VERSION,
      entries: ENTRIES,
      to: TO,
      inline: { type: 'boolean', default: false, description: "Also return the file's bytes, base64 (the web app saves them as a download)" },
    },
  },
  doctor: {
    type: 'object',
    properties: { fix: { type: 'boolean', default: false, description: 'Download Chromium when it is missing' } },
  },
} as const;

/** One thing MOGA needs on this computer, whether it is met, and the command that meets it. */
export type Check = {
  id: 'node' | 'chromium' | 'engine' | 'ffmpeg';
  ok: boolean;
  detail: string;
  need: string;
  fix?: string;
  fixable?: boolean;
  fixed?: boolean;
};
/** How many entries a packed log holds, and where they came from. */
export type LogCounts = { entries: number; errors: number; fromDisk: number; fromApp: number; conversations?: number };

export type DiagnosticsResults = {
  logs: { total: number; entries: Entry[] };
  export_logs: { path: string; url?: string; content?: string; counts: LogCounts };
  export_feedback: { path: string; url?: string; bytes: number; feedback: number; content?: string };
  doctor: { ok: boolean; summary: string; checks: Check[] };
};
