// What a ComfyUI server says (its server.py and execution.py), as far as this extension needs it. Pure: `ask` is fetch.
export type Graph = Record<string, { class_type: string; inputs: Record<string, unknown>; _meta?: { title?: string } }>;
export type Made = { filename: string; subfolder: string; type: string };
type Entry = {
  prompt?: [number, string, Graph, ...unknown[]];
  outputs?: Record<string, unknown>;
  status?: { status_str?: string; messages?: [string, any][] } | null;
};
export type Run = { id: string; graph: Graph; name: string; made: Made[] };
export type State = { done: false } | { done: true; made: Made[]; error?: string };

const isMade = (v: unknown): v is Made => typeof (v as Made | null)?.filename === 'string' && typeof (v as Made).type === 'string';
/** The files a run kept, whatever the node calls its list (images, gifs, audio); not the previews it threw away. */
export const madeBy = (e: Entry): Made[] =>
  Object.values(e.outputs ?? {})
    .flatMap((node) => Object.values((node ?? {}) as object))
    .flatMap((list) => (Array.isArray(list) ? list.filter(isMade) : []))
    .filter((m) => m.type === 'output');

/** The texts a person wrote into the workflow: every input of that kind that is a text and not a wire. */
export function texts(graph: Graph) {
  return Object.entries(graph).flatMap(([node, n]) =>
    Object.entries(n.inputs)
      .filter(([name, v]) => typeof v === 'string' && /^(text|prompt|text_g|text_l|clip_l|t5xxl|positive|negative|positive_prompt|negative_prompt)$/.test(name))
      .map(([name, v]) => ({ node, name, title: n._meta?.title ?? n.class_type, value: v as string })),
  );
}
/** The workflow with other texts, and new seeds so it makes something new. */
export function changed(graph: Graph, words: Record<string, string>, seed: number): Graph {
  return Object.fromEntries(
    Object.entries(graph).map(([node, n]) => [
      node,
      {
        ...n,
        inputs: Object.fromEntries(
          Object.entries(n.inputs).map(([name, v]) => [
            name,
            words[`${node}.${name}`] ?? (typeof v === 'number' && /^(seed|noise_seed)$/.test(name) ? seed : v),
          ]),
        ),
      },
    ]),
  );
}
export function nameOf(graph: Graph): string {
  const words = texts(graph)
    .map((t) => t.value.trim())
    .find(Boolean);
  return (words ?? Object.values(graph)[0]?.class_type ?? '?').replace(/\s+/g, ' ').slice(0, 60);
}

/** Its workflows, newest first: each run once, however often it ran with the same words. */
export function runs(history: Record<string, Entry>): Run[] {
  const seen = new Set<string>();
  return Object.entries(history)
    .reverse()
    .flatMap(([id, e]) => {
      const graph = e.prompt?.[2];
      if (!graph || typeof graph !== 'object') return [];
      const same = JSON.stringify(changed(graph, {}, 0));
      if (seen.has(same)) return [];
      seen.add(same);
      return [{ id, graph, name: nameOf(graph), made: madeBy(e) }];
    });
}
export function stateOf(history: Record<string, Entry>, id: string): State {
  const e = history[id];
  if (!e) return { done: false };
  if (e.status?.status_str !== 'error') return { done: true, made: madeBy(e) };
  const why = e.status.messages?.find(([name]) => name === 'execution_error')?.[1]?.exception_message;
  return { done: true, made: [], error: typeof why === 'string' ? why.trim() : 'ComfyUI stopped' };
}
export const refused = (body: any): string => {
  const node = Object.values(body?.node_errors ?? {})[0] as { errors?: { message?: string; details?: string }[] } | undefined;
  const e = node?.errors?.[0] ?? body?.error;
  return [e?.message, e?.details].filter(Boolean).join(': ') || 'ComfyUI refused the workflow';
};
export const fileUrl = (at: string, m: Made) =>
  `${at}/view?filename=${encodeURIComponent(m.filename)}&subfolder=${encodeURIComponent(m.subfolder ?? '')}&type=${encodeURIComponent(m.type)}`;
export const kindOf = (name: string): 'Image' | 'Video' | null =>
  /\.(png|jpe?g|webp)$/i.test(name) ? 'Image' : /\.(mp4|webm|mov)$/i.test(name) ? 'Video' : null;
