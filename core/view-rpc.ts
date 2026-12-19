import type { PanelNotice } from './panel-rpc.ts';

/** A version of a view's code, as the Studio's native side runs it (studio/ext/moga-native/src/extension.rs). */
export type ViewLoad = {
  /** Goes up with each version handed out: what the code says and asks names it. */
  n: number;
  /** The extension, as NSH names an app. */
  app: string;
  /** One module of TSX that imports only NSH's. */
  code: string;
  /** Never the network: what it fetches goes through MOGA (ops/panel/fetch.ts). */
  capabilities: { host: string[] };
  dataDir: string;
  memoryMb: number;
  callMs: number;
};

/** An open view of an extension. */
export type ViewShown = {
  session: string;
  extension: string;
  view: string;
  title: string;
  version: string;
  /** Goes up with each change: an answer older than the one shown is dropped. */
  seq: number;
  /** stopped: its access ended. Opening it again starts anew. */
  state: 'on' | 'stopped';
  /** The newest version to run: it takes the place of the one that shows once it said it is ready. */
  load: ViewLoad | null;
  notice: PanelNotice | null;
};
/** `show`: the version that said it is ready is the one that runs now. */
export type ViewReply = { shown: ViewShown; show: boolean };
export type ViewResults = { open_view: ViewShown; view_event: ViewReply; view_call: { value: unknown }; close_view: { closed: boolean } };

const session = { type: 'string', description: 'The open view, as open_view answered it' } as const;
const n = { type: 'integer', minimum: 1, description: 'The version of the code it is about: load.n' } as const;
export const viewInputs = {
  open_view: {
    type: 'object',
    required: ['extension', 'view'],
    properties: {
      extension: { type: 'string', description: 'The extension, as extensions lists it: @local/wind' },
      view: { type: 'string', description: 'The view’s id in that extension' },
    },
  },
  view_event: {
    type: 'object',
    required: ['session', 'n', 'kind'],
    properties: {
      session,
      n,
      kind: { type: 'string', enum: ['ready', 'failed'], description: 'ready: the version drew itself. failed: it did not start' },
      detail: { type: 'string', maxLength: 2000, description: 'failed: the line of the code and what is wrong' },
    },
  },
  view_call: {
    type: 'object',
    required: ['session', 'n', 'operation'],
    properties: {
      session,
      n,
      operation: { type: 'string', maxLength: 80, description: 'The operation the extension’s code asks for' },
      input: { type: 'object', description: 'Its input, held to what the person let the extension do' },
    },
  },
  close_view: { type: 'object', required: ['session'], properties: { session } },
} as const;
