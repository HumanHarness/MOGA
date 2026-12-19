// What a panel's code may answer (docs/decisions/tool-panels.md): the controls it describes, the numbers it needs and what it
// asks to do. The guest is not believed: each answer is read here field by field, and anything unknown, too long or too deep
// refuses the whole answer. Pure, and shared with the Studio, which draws the result.

export type PanelNode =
  | { type: 'column' | 'row'; children: PanelNode[] }
  | { type: 'text'; text: string; muted: boolean }
  | { type: 'button'; id: string; label: string; disabled: boolean }
  | { type: 'slider'; id: string; label: string; disabled: boolean; value: number; min: number; max: number; step: number }
  | { type: 'pad'; id: string; label: string; disabled: boolean; x: number; y: number };
export type Need = { label: string; min: number; max: number; attrs: string[]; turn: boolean };
export type PanelAct = { do: 'commit' } | { do: 'cancel' } | { do: 'preview' | 'set'; values: Record<string, number> };
export type PanelAnswer = { view: PanelNode; needs: Record<string, Need>; uses: { playhead: boolean }; acts: PanelAct[] };

export const MAX_ANSWER = 64 * 1024;
const MAX_NODES = 64;
const MAX_DEPTH = 6;
const MAX_PARAMS = 6;
const MAX_ACTS = 16;
const LIMIT = 1e7;

const bad = (why: string) => new Error(`The panel answered something MOGA cannot show: ${why}`);
const fields = (v: unknown, where: string): Record<string, unknown> => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw bad(`${where} is not an object`);
  return v as Record<string, unknown>;
};
function only(v: Record<string, unknown>, where: string, keys: readonly string[]) {
  const unknown = Object.keys(v).find((k) => !keys.includes(k));
  if (unknown !== undefined) throw bad(`${where} has an unknown property "${unknown.slice(0, 40)}"`);
}
const words = (v: unknown, where: string, max: number) => {
  if (typeof v !== 'string' || v.length > max || /[\p{Cc}\p{Cf}]/u.test(v)) throw bad(`${where} must be plain text of at most ${max} characters`);
  return v;
};
const num = (v: unknown, where: string) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > LIMIT) throw bad(`${where} must be a number`);
  return v;
};
const unit = (v: unknown, where: string) => (v === undefined ? 0.5 : Math.min(1, Math.max(0, num(v, where))));
const flag = (v: unknown, where: string) => {
  if (v !== undefined && typeof v !== 'boolean') throw bad(`${where} must be true or false`);
  return v === true;
};

function node(v: unknown, depth: number, count: { n: number }): PanelNode {
  if (depth > MAX_DEPTH || ++count.n > MAX_NODES) throw bad(`at most ${MAX_NODES} controls, ${MAX_DEPTH} deep`);
  const o = fields(v, 'a control');
  const { type } = o;
  switch (type) {
    case 'column':
    case 'row': {
      only(o, type, ['type', 'children']);
      const children = o.children ?? [];
      if (!Array.isArray(children)) throw bad(`${type} children must be a list`);
      return { type, children: children.map((c) => node(c, depth + 1, count)) };
    }
    case 'text':
      only(o, type, ['type', 'text', 'muted']);
      return { type, text: words(o.text, 'text', 200), muted: flag(o.muted, 'muted') };
    case 'button':
      only(o, type, ['type', 'id', 'label', 'disabled']);
      return { type, ...control(o, type) };
    case 'slider': {
      only(o, type, ['type', 'id', 'label', 'disabled', 'value', 'min', 'max', 'step']);
      const min = num(o.min, 'min');
      const max = num(o.max, 'max');
      if (max <= min) throw bad('a slider’s max must be above its min');
      const step = o.step === undefined ? (max - min) / 100 : num(o.step, 'step');
      if (step <= 0) throw bad('a slider’s step must be above 0');
      return { type, ...control(o, type), value: Math.min(max, Math.max(min, num(o.value, 'value'))), min, max, step };
    }
    case 'pad':
      only(o, type, ['type', 'id', 'label', 'disabled', 'x', 'y']);
      return { type, ...control(o, type), x: unit(o.x, 'x'), y: unit(o.y, 'y') };
    default:
      throw bad('a control it does not have');
  }
}
function control(o: Record<string, unknown>, where: string) {
  if (typeof o.id !== 'string' || !/^\d+(\.\d+)*$/.test(o.id) || o.id.length > 40) throw bad(`${where} has no place`);
  return { id: o.id, label: words(o.label, `${where} label`, 48), disabled: flag(o.disabled, 'disabled') };
}

const NAME = /^[a-z][a-zA-Z0-9]{0,23}$/;
function need(v: unknown, name: string): Need {
  const o = fields(v, name);
  only(o, name, ['label', 'min', 'max', 'attrs', 'turn']);
  const min = num(o.min, `${name}.min`);
  const max = num(o.max, `${name}.max`);
  if (max <= min) throw bad(`${name}.max must be above its min`);
  const attrs = o.attrs ?? [];
  if (!Array.isArray(attrs) || attrs.length > 16) throw bad(`${name}.attrs must be a list of at most 16`);
  return { label: words(o.label, `${name}.label`, 32), min, max, attrs: attrs.map((a) => words(a, `${name}.attrs`, 40)), turn: flag(o.turn, `${name}.turn`) };
}

function act(v: unknown, needs: Record<string, Need>): PanelAct {
  const o = fields(v, 'an action');
  if (o.do === 'commit' || o.do === 'cancel') return { do: o.do };
  if (o.do !== 'preview' && o.do !== 'set') throw bad('an action it does not have');
  const values = Object.entries(fields(o.values, 'values')).map(([k, n]) => {
    if (!Object.hasOwn(needs, k)) throw bad('a value for a parameter it did not ask for');
    return [k, num(n, k)] as const;
  });
  return { do: o.do, values: Object.fromEntries(values) };
}

/** Reads one answer of the guest, or throws with what is wrong. */
export function readAnswer(text: string): PanelAnswer {
  if (text.length > MAX_ANSWER) throw bad('it is too long');
  const o = fields(JSON.parse(text), 'it');
  const asked = Object.entries(o.needs === null || o.needs === undefined ? {} : fields(o.needs, 'parameters'));
  if (asked.length > MAX_PARAMS) throw bad(`at most ${MAX_PARAMS} parameters`);
  const needs = Object.fromEntries(
    asked.map(([k, v]) => {
      if (!NAME.test(k)) throw bad('a parameter’s name must be letters and digits');
      return [k, need(v, k)];
    }),
  );
  const acts = o.acts ?? [];
  if (!Array.isArray(acts) || acts.length > MAX_ACTS) throw bad(`at most ${MAX_ACTS} actions at a time`);
  return {
    view: node(o.view, 0, { n: 0 }),
    needs,
    uses: { playhead: (o.uses as { playhead?: unknown } | undefined)?.playhead === true },
    acts: acts.map((a) => act(a, needs)),
  };
}

/** The controls of a description, in order. */
export const controlsOf = (v: PanelNode): PanelNode[] => ('children' in v ? v.children.flatMap(controlsOf) : [v]);
