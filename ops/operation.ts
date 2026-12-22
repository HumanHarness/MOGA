// What an operation is, shared by ops/registry.ts and the modules under ops/registry/ that hold groups of operations.
import type { ValidateFunction } from 'ajv';
import { rpcInputs, type RpcInput, type RpcName, type RpcResults } from '../core/operation-rpc.ts';
import type { Context } from './context.ts';
import { admit } from './extension-access.ts';
import type { Lease } from './extension-lease.ts';

// Inputs are checked against each operation's JSON Schema before run() sees them.
export type In = Record<string, any>;
export type Operation = {
  name: string;
  fr: string;
  description: string;
  input: { type: 'object'; required?: readonly string[]; properties: Record<string, unknown> };
  positional?: string[];
  image?: boolean;
  mutates?: boolean;
  /** A change that runs long and changes the project through other operations (an agent's turn): it does not hold the
   * project's lock (history.exclusive), or those operations would wait for it. */
  unlocked?: boolean;
  /** Changes something outside the project's history: files it writes (out/, another folder), the MOGA home, the Studio, a
   * job, or a service. With mutates, it decides whether MCP calls the operation read-only. */
  writes?: boolean;
  /** Deletes or takes down something (MCP destructiveHint). */
  destructive?: boolean;
  /** Calling it again with the same input changes nothing more (MCP idempotentHint; read-only operations always are). */
  idempotent?: boolean;
  /** Reaches a service on the internet (MCP openWorldHint): MOGA Hub, a website, a Git remote. */
  openWorld?: boolean;
  /** Writes the history itself (restore and snapshot are not wrapped in a commit of their own). */
  keepsHistory?: boolean;
  /** The slow part of a change that needs nothing of the project's but to read it (a download, a page opened, a clone, a
   * proof run): done before the change takes the project's lock, so other changes (a person's drag in the Studio, the
   * agent of another conversation) do not wait for it. What it returns is `run`'s third argument; `run` then only
   * writes, under the lock. */
  prepare?: (ctx: Context, i: In) => Promise<unknown>;
  run: (ctx: Context, i: In, prepared?: any) => unknown;
  validate?: ValidateFunction;
  /** Project-independent checks across fields, also applied before the first step of a batch. */
  checkInput?: (input: In) => void;
};

/** The registry normalizes legacy arguments and validates this schema before calling run. */
export function rpcOperation<N extends RpcName, P = undefined>(
  name: N,
  spec: Omit<Operation, 'input' | 'name' | 'prepare' | 'run'> &
    (
      | { prepare?: never; run(ctx: Context, input: RpcInput<NoInfer<N>>): RpcResults[NoInfer<N>] | Promise<RpcResults[NoInfer<N>]> }
      | {
          prepare(ctx: Context, input: RpcInput<NoInfer<N>>): Promise<P>;
          run(ctx: Context, input: RpcInput<NoInfer<N>>, prepared: NoInfer<P>): RpcResults[NoInfer<N>] | Promise<RpcResults[NoInfer<N>]>;
        }
    ),
): Operation {
  const { prepare, run, ...fields } = spec;
  return {
    ...fields,
    name,
    input: rpcInputs[name],
    ...(prepare && { prepare: (ctx, input) => prepare(ctx, input as RpcInput<N>) }),
    run: (ctx, input, prepared) => run(ctx, input as RpcInput<N>, prepared),
  };
}

let byName: Record<string, Operation> = {};

/** An operation by name, as it describes itself: ops/registry.ts hands over its list once it is built. */
export function operation(name: string): Operation {
  const op = byName[name];
  if (!op) throw new Error(`unknown operation "${name}"`);
  return op;
}

/** Runs an operation as a part of the one running: no log step, input check or commit of its own. Its `run` is never
 * called any other way, or an extension's call would reach one it was not granted (test/extensions.test.ts looks for it). */
export function runInside(ctx: Context, name: string, input: In): unknown {
  const op = operation(name);
  admit(ctx, op.name, input);
  return op.run(ctx, input);
}

/** Every operation, once ops/registry.ts has handed its list over (none before). */
export const operations = (): Operation[] => Object.values(byName);

type Runner = (name: string, input: unknown, ctx: Context) => Promise<unknown>;
let runner: Runner | undefined;

/** Runs another operation through the registry (validated, logged, committed), from a module the registry imports:
 * ops/registry.ts sets the runner once its list is built, so no module imports the registry back. */
export const runOperation: Runner = (name, input, ctx) => {
  if (!runner) throw new Error(`the operation registry is not loaded (running ${name})`);
  return runner(name, input, ctx);
};

/** Runs an operation for an extension, held to what the person let it do in this project. The host calls this; the
 * extension's code sees only what it answers. */
export function runAsExtension(lease: Lease, name: string, input: unknown, ctx: Context): Promise<unknown> {
  const signal = ctx.signal ? AbortSignal.any([ctx.signal, lease.signal]) : lease.signal;
  return runOperation(name, input, { ...ctx, extension: lease, signal });
}

/** Nested calls to an rpcOperation keep its checked input and result across registry dispatch. */
export function runRpcOperation<N extends RpcName>(name: N, input: RpcInput<NoInfer<N>>, ctx: Context): Promise<RpcResults[N]> {
  return runOperation(name, input, ctx) as Promise<RpcResults[N]>;
}

export function setRunner(run: Runner, ops: Record<string, Operation> = {}) {
  runner = run;
  byName = ops;
}
