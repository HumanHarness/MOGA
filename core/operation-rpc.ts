// JSON operations shared by the registry and the Studio's Hono client. Runtime validation stays in registry.run.
import type { FromSchema } from 'json-schema-to-ts';
import type { Hono } from 'hono';
import type { Grader, Param, Stop, keysOf } from './params.ts';
import type { Tokens } from './types.ts';

export const rpcInputs = {
  element_params: {
    type: 'object',
    required: ['composition', 'element'],
    properties: {
      composition: { type: 'string', description: 'Composition name (file in compositions/ without .json)' },
      element: { type: 'string', description: 'The element id or name' },
      t: { type: 'number', minimum: 0, description: "A moment, seconds from the element's start: answer each value there too (now)" },
      stops: { type: 'boolean', description: 'false: leave out every stop and the keys (with t, just each value there: a small answer for a long baked path)' },
    },
  },
} as const;

export type ElementParams = {
  element: string;
  name?: string;
  type: string;
  tag?: string;
  start: number;
  end: number;
  fps: number;
  theme?: string;
  params: (Param & { stops?: Stop[] })[];
  keys?: ReturnType<typeof keysOf>;
  tokens?: Tokens;
  now?: Record<string, unknown>;
  graded?: Grader[];
};

export type RpcResults = {
  element_params: ElementParams;
};

export type RpcName = keyof typeof rpcInputs;
// Keep additional properties compatible over the wire. Studio authors use the declared property names.
export type RpcInput<N extends RpcName> = FromSchema<(typeof rpcInputs)[N] & { additionalProperties: false }>;
export type Reply<T> = { ok: true; result: T } | { ok: false; error: string; ref?: string };
export type OperationsApp = Hono<
  {},
  {
    [N in RpcName as `/${N}`]: {
      $post: { input: { json: RpcInput<N> }; output: Reply<RpcResults[N]>; outputFormat: 'json'; status: 200 | 400 };
    };
  }
>;
