// How full a conversation's context is, and what fills it (chat_context): the composer's ring and the breakdown it
// opens. The total is what the model read on its latest request when the engine says (the api loop's usage, Claude
// Code's and Codex's per-request counts); each part is estimated from its text and scaled to that total, so the parts
// add up to what the model really read. Without a count from the engine the parts are the estimate.

/** What a part of the context is. */
export type ContextSource =
  | 'system'
  | 'tools'
  | 'input'
  | 'skills'
  | 'quotes'
  | 'references'
  | 'composition'
  | 'summary'
  | 'replies'
  | 'thinking'
  | 'tool-calls';
export const CONTEXT_SOURCES: ContextSource[] = [
  'system',
  'tools',
  'input',
  'skills',
  'quotes',
  'references',
  'composition',
  'summary',
  'replies',
  'thinking',
  'tool-calls',
];
export type ContextPart = { source: ContextSource; tokens: number; tools?: { name: string; calls: number; tokens: number }[] };
export type ContextUsage = {
  engine: string;
  model?: string;
  /** Tokens in the context now: what the model read last (measured) or the estimate. */
  used: number;
  /** How many it can read at most. */
  window: number;
  /** Where the window comes from: the engine said, a known model, or a guess for a model MOGA does not know. */
  windowFrom: 'engine' | 'model' | 'guess';
  /** used is the engine's own count of the latest request (else an estimate from the text). */
  measured: boolean;
  /** Past this many tokens the conversation is compacted before the next turn (the api engines). */
  compactAt?: number;
  /** Largest first. */
  parts: ContextPart[];
  /** What the conversation cost so far, in US dollars (the usage ledger): its own calls, and with an orchestrator's
   * the assignments it started. */
  cost?: SessionCost;
};
export type SessionCost = {
  /** Everything: the conversation and its assignments. */
  total: number;
  own: number;
  assignments: { count: number; cost: number };
  calls: number;
  /** Calls with no price, left out of the total. */
  unpriced: number;
  /** Some of it is worked out at the official price (the service did not say). */
  atPrice: boolean;
  /** Some calls ran on a subscription: their cost is what the same tokens would cost on a key. */
  subscription: boolean;
};

const CJK = /[぀-ヿ㐀-鿿豈-﫿가-힯]/g;
/** A model's tokens for a text, roughly: a CJK character is about one, other text about four characters each. */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  const cjk = text.match(CJK)?.length ?? 0;
  return cjk + Math.ceil((text.length - cjk) / 4);
}

/** The tags MOGA's prompt wraps what the person brought in (chat.ts compose), by what they are. */
const TAGS: [RegExp, ContextSource][] = [
  [/<skill\b[^>]*?(?:\/>|>[\s\S]*?<\/skill>)/g, 'skills'],
  [/<how-to\b[^>]*>[\s\S]*?<\/how-to>/g, 'system'],
  [/<earlier-in-this-chat\b[^>]*>[\s\S]*?<\/earlier-in-this-chat>/g, 'summary'],
  [/<(quote|moment|note|example)\b[^>]*?(?:\/>|>[\s\S]*?<\/\1>)/g, 'quotes'],
  [/<(mention|looking-at)\b[^>]*?(?:\/>|>[\s\S]*?<\/\1>)/g, 'references'],
  [/<(composition-now|composition-changed|motion-presets|color-roles)\b[^>]*>[\s\S]*?<\/\1>/g, 'composition'],
];
/** A message the person sent, as the model read it, split into what they wrote and what came with it. */
export function splitPrompt(text: string): Partial<Record<ContextSource, number>> {
  const out: Partial<Record<ContextSource, number>> = {};
  let rest = text;
  for (const [re, source] of TAGS)
    rest = rest.replace(re, (m) => {
      out[source] = (out[source] ?? 0) + estimateTokens(m);
      return '';
    });
  const input = estimateTokens(rest.trim());
  if (input) out.input = (out.input ?? 0) + input;
  return out;
}

/** Tallies parts as they are found. */
class Tally {
  sums = new Map<ContextSource, number>();
  tools = new Map<string, { calls: number; tokens: number }>();
  add(source: ContextSource, tokens: number) {
    if (tokens > 0) this.sums.set(source, (this.sums.get(source) ?? 0) + tokens);
  }
  addAll(parts: Partial<Record<ContextSource, number>>) {
    for (const [k, v] of Object.entries(parts)) this.add(k as ContextSource, v ?? 0);
  }
  tool(name: string, tokens: number, call: boolean) {
    const t = this.tools.get(name) ?? { calls: 0, tokens: 0 };
    this.tools.set(name, { calls: t.calls + (call ? 1 : 0), tokens: t.tokens + tokens });
    this.add('tool-calls', tokens);
  }
  total() {
    let n = 0;
    for (const v of this.sums.values()) n += v;
    return n;
  }
  /** The parts, scaled so they add up to `to` (none: as estimated), largest first. */
  parts(to?: number): ContextPart[] {
    const sum = this.total();
    const k = to && sum ? to / sum : 1;
    const tools = [...this.tools].map(([name, t]) => ({ name, calls: t.calls, tokens: Math.round(t.tokens * k) })).sort((a, b) => b.tokens - a.tokens);
    return [...this.sums]
      .map(([source, tokens]) => ({ source, tokens: Math.round(tokens * k), ...(source === 'tool-calls' && tools.length ? { tools } : {}) }))
      .sort((a, b) => b.tokens - a.tokens);
  }
}

const rec = (v: unknown): Record<string, any> => (v && typeof v === 'object' ? (v as Record<string, any>) : {});
const textOf = (content: unknown): string =>
  typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content.map((p) => (rec(p).type === 'text' ? String(rec(p).text ?? '') : '')).join('\n')
      : '';
/** A picture in a message: about what a model reads for one at its usual size. */
const IMAGE_TOKENS = 1_000;

/** An api conversation as the model last read it (the transcript the api loop keeps): every message by what it is. */
export function tallyTranscript(messages: unknown[], toolsTokens = 0): Tally {
  const t = new Tally();
  t.add('tools', toolsTokens);
  const names = new Map<string, string>();
  for (const raw of messages) {
    const m = rec(raw);
    if (m.role === 'system') t.add('system', estimateTokens(textOf(m.content)));
    else if (m.role === 'user') {
      t.addAll(splitPrompt(textOf(m.content)));
      if (Array.isArray(m.content)) t.add('tool-calls', m.content.filter((p: unknown) => rec(p).type === 'image_url').length * IMAGE_TOKENS);
    } else if (m.role === 'assistant') {
      t.add('replies', estimateTokens(textOf(m.content)));
      t.add('thinking', estimateTokens(String(m.reasoning_content ?? '')));
      for (const c of (m.tool_calls ?? []) as unknown[]) {
        const f = rec(rec(c).function);
        let name = String(f.name ?? 'tool');
        // an operation called through run is named by what it ran
        if (name === 'run')
          try {
            name = String(rec(JSON.parse(f.arguments || '{}')).name || name);
          } catch {
            // broken arguments: named run
          }
        names.set(String(rec(c).id), name);
        t.tool(name, estimateTokens(String(f.name ?? '') + String(f.arguments ?? '')), true);
      }
    } else if (m.role === 'tool') t.tool(names.get(String(m.tool_call_id)) ?? 'tool', estimateTokens(textOf(m.content)), false);
  }
  return t;
}

/** A conversation an engine keeps itself (Claude Code, Codex): estimated from what MOGA sent it and what came back. A
 * tool's answer stays with the engine, so only its call counts. */
export function tallyMessages(
  system: string,
  messages: { role: 'user' | 'agent'; prompt: string; thinking?: string[]; tools?: { name: string; input?: unknown }[] }[],
): Tally {
  const t = new Tally();
  t.add('system', estimateTokens(system));
  for (const m of messages) {
    if (m.role === 'user') {
      t.addAll(splitPrompt(m.prompt));
      continue;
    }
    t.add('replies', estimateTokens(m.prompt));
    for (const x of m.thinking ?? []) t.add('thinking', estimateTokens(x));
    for (const c of m.tools ?? []) t.tool(c.name, estimateTokens(c.name + JSON.stringify(c.input ?? {})), true);
  }
  return t;
}

/** How much a model can read, for the models MOGA's engines offer; a guess for the rest. */
export function windowOf(model = ''): { window: number; from: 'model' | 'guess' } {
  const m = model.toLowerCase();
  if (/\[1m\]|-1m\b/.test(m)) return { window: 1_000_000, from: 'model' };
  // the deepseek engine named alone answers with its default, a DeepSeek V4
  if (/^deepseek$|deepseek-v4/.test(m)) return { window: 1_000_000, from: 'model' };
  if (/deepseek/.test(m)) return { window: 128_000, from: 'model' };
  if (/claude|opus|sonnet|haiku|fable/.test(m)) return { window: 200_000, from: 'model' };
  if (/gpt-5|codex/.test(m)) return { window: 400_000, from: 'model' };
  if (/gemini/.test(m)) return { window: 1_000_000, from: 'model' };
  return { window: 128_000, from: 'guess' };
}

export function contextUsage(i: {
  engine: string;
  model?: string;
  tally: Tally;
  /** What the engine counted on the latest request. */
  measured?: number;
  /** The window as the engine said it. */
  window?: number;
  compactAt?: number;
}): ContextUsage {
  const known = i.window ? { window: i.window, from: 'engine' as const } : windowOf(i.model);
  const measured = !!i.measured && i.measured > 0;
  const parts = i.tally.parts(measured ? i.measured : undefined);
  return {
    engine: i.engine,
    ...(i.model ? { model: i.model } : {}),
    used: measured ? i.measured! : i.tally.total(),
    window: known.window,
    windowFrom: known.from,
    measured,
    ...(i.compactAt ? { compactAt: i.compactAt } : {}),
    parts,
  };
}
