// The Studio has no private API: it calls the same registry operations as the CLI and MCP.
export type Composition = { name: string; title: string; duration: number; scenes: number; openNotes: number };
export type Asset = { name: string; type: string | null; description: string; usedBy: string[] };
export type Issue = {
  rule: string;
  severity: 'error' | 'warn' | 'review';
  scene?: string;
  layer?: string;
  t?: number;
  message: string;
  fix: string;
  theme?: string;
};
export type Lint = { errors: number; warnings: number; reviews?: number; issues: Issue[] };
export type Note = { id: string; t: number; scene: string; layer?: string; text: string; author: string; status: 'open' | 'resolved' };
export type Info = { name: string; compositions: Composition[]; assets: string[]; langs: string[] };
export type Target = { kind: 'composition' | 'asset'; name: string };

export async function op<T>(name: string, input: object = {}): Promise<T> {
  const r = await fetch(`/api/ops/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) });
  const body = (await r.json()) as { ok: boolean; result: T; error?: string };
  if (!body.ok) throw new Error(body.error);
  return body.result;
}

export function onProjectChange(cb: () => void): () => void {
  const es = new EventSource('/api/events');
  es.onmessage = () => cb();
  return () => es.close();
}
