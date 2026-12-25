import path from 'node:path';
import { Project, findProject } from './project.ts';
import { Renderer } from './render.ts';
import { EngineRenderer } from './engine-draw.ts';
import { Chats } from '../agent/chat.ts';
import { openChats } from './open-chats.ts';
import type { DeckStage } from './presentation-deck.ts';
import type { Lease } from './extension-lease.ts';

// Everything an operation needs. One per process; the renderer starts Chromium lazily.
export type Surface = 'cli' | 'mcp' | 'http';
export type Context = {
  project: Project;
  renderer: Renderer;
  chats: Chats;
  outDir: string;
  /** On web, the stage for an offline HTML deck is bundled at build time, not by a Node subprocess. */
  htmlDeckStage?: () => Promise<DeckStage>;
  surface?: Surface;
  /** The conversation turn an agent works for (moga mcp --by <chat>:<message>), kept on the commits it makes. */
  by?: { chat: string; message: string };
  /** An agent whose turn is linted once at its end (the api loop): an edit answers without lint, so a change made
   * over several steps is not judged half-done. */
  lintAtEnd?: boolean;
  /** This call, by its agent's connection and request: kept on the commits it makes, so one sent again after a loss is
   * known to be made (mcp/server.ts). */
  call?: string;
  /** An agent outside MOGA's conversations: the program it runs in (from MCP initialize) and its connection. */
  client?: string;
  session?: string;
  /** The extension this call is made for (ops/extension-access.ts): set by runAsExtension alone, never from a request. */
  extension?: Lease;
  onChange?: (e: { op: string; input: unknown }) => void;
  /** Hears how far a slow step got (a download: bytes so far and in all): the CLI draws a line, MCP sends progress
   * notifications. */
  progress?: (p: { done: number; total: number | null; message: string }) => void;
  /** Stops the operation's slow step when the caller goes away (an MCP request cancelled). */
  signal?: AbortSignal;
  /** Opened by a person's or an agent's program (the CLI, MCP, the Studio's server), not by a test or a script: a
   * project still in JSON is converted to TSX before its first operation (ops/registry/convert-project.ts). */
  opened?: boolean;
  /** MOGA's own conversion of a project it opened (convertOnOpen): made in a view of a public link too, whose copy here
   * is drawn in today's format like any other and never sends anything. */
  converting?: boolean;
  /** The project's files are not all here yet (the web version reads only moga.json until an operation needs the rest):
   * whether it is still in JSON cannot be told, so convertOnOpen waits for a later operation. */
  unread?: () => boolean;
  /** What converting needs loaded first, where it is not at hand (the web version: MOGA's engine library). */
  convertReady?: () => Promise<void>;
  /** The web build combines the stage's fonts and token sheets under content-hashed URLs. */
  previewStyles?: () => Promise<string[]>;
};

export function createContext(dir?: string, { baseUrl, opened }: { baseUrl?: string; opened?: boolean } = {}): Context {
  const root = dir ? path.resolve(dir) : findProject();
  if (!root) throw new Error('no moga.json found here or above; pass --project <dir>');
  const project = new Project(root);
  return {
    project,
    renderer: new EngineRenderer(project, { baseUrl }),
    chats: openChats(project),
    outDir: path.join(project.dir, 'out'),
    ...(opened ? { opened } : {}),
  };
}
