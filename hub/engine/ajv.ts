// Ajv as the engine's bundle has it (engine/build.ts): a Worker may not make code from strings, which is how Ajv
// compiles a schema, so every operation's validator is compiled when the bundle is built (Ajv standalone) and looked
// up here by its schema.
import * as compiled from 'moga-engine:validators';

const all = compiled as unknown as Record<string, unknown> & { KEYS: Record<string, string> };
export type ErrorObject = { instancePath: string; message?: string; keyword: string; params: Record<string, unknown> };

export class Ajv {
  constructor(_o?: unknown) {}
  compile(schema: unknown) {
    const k = all.KEYS[JSON.stringify(schema)];
    if (!k) throw new Error('this operation has no validator built in: build the engine again (hub/engine/build.ts)');
    return all[k];
  }
  errorsText(errors?: ErrorObject[] | null) {
    return (errors ?? []).map((e) => `${e.instancePath || 'input'} ${e.message ?? e.keyword}`).join('; ');
  }
}
export default Ajv;
