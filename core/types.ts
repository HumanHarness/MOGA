// The MOGA document model (DP1). These types describe the JSON files in a project and what compile() makes of them.

/** Seconds (2.5), frames ("75f") or beats ("4b", needs meta.bpm). */
export type Time = number | string;
/** A literal, or a "{token.path}" reference. */
export type Value = string | number | boolean | null | undefined;
export type Props = Record<string, Value | Record<string, Value>>;
export type Spring = { stiffness: number; damping: number };
export type Ease = string | Spring | { linear: number };

export type Segment = { prop: string; from?: Value; to: Value; at?: Time; ease?: Ease; dur?: number };
export type TransitionType = 'cut' | 'fade' | 'push' | 'zoom';
export type Transition = { type: TransitionType; dur?: Time };
export type LayerType = 'text' | 'rect' | 'image' | 'component';

export type Asset = { description?: string; type: LayerType; props?: Props; anim?: Segment[]; preview?: { props?: Props; background?: string } };
export type Layer = { id: string; use?: string; type?: LayerType; props?: Props; anim?: Segment[]; idle?: boolean; bleed?: boolean };
export type Scene = { id: string; start: Time; end: Time; transition?: Transition; background?: string; layers?: Layer[] };
export type Note = { id: string; t: number; text: string; author: string; status: 'open' | 'resolved'; resolution?: string; scene?: string; layer?: string };
export type Meta = {
  title?: string;
  width: number;
  height: number;
  fps: number;
  bpm?: number;
  theme: 'light' | 'dark';
  background?: string;
  seed?: string;
  variant?: string;
};
export type Doc = { version?: number; meta?: Partial<Meta>; scenes?: Scene[]; notes?: Note[]; assets?: Record<string, Asset> };

export type Token = { type?: string; value: any; dark?: any };
export type Tokens = Record<string, Token>;
export type TokenTree = { [k: string]: unknown };

export type CompiledSegment = Segment & { at: number };
export type CompiledTransition = { type: TransitionType; dur?: number };
export type CompiledLayer = Omit<Layer, 'props' | 'anim'> & { type: LayerType; props: Props; anim: CompiledSegment[]; description?: string };
export type CompiledScene = Omit<Scene, 'start' | 'end' | 'transition' | 'layers'> & {
  index: number;
  startFrame: number;
  endFrame: number;
  start: number;
  end: number;
  transition?: CompiledTransition;
  layers: CompiledLayer[];
};
export type OffFrame = { scene: string; layer?: string; field: string; value: Time; frame: number; off: number };
export type Compiled = { doc: Doc; tokens: Tokens; scenes: CompiledScene[]; meta: Meta; frames: number; offFrame: OffFrame[] };

export type Range = { fromFrame: number; toFrame: number; from: number; to: number; frames: number };
export type Live = { scene: CompiledScene; lt: number; pin: number; inType: TransitionType | null; pout: number; outType: TransitionType | null };
export type EaseSpec = { kind: 'spring'; k: number; z: number; settle: number } | { kind: 'linear'; d: number; settle: number };

/** A lint finding: rule id, severity, where, and a fix an agent can act on. */
export type Severity = 'error' | 'warn';
export type Issue = { rule: string; severity: Severity; message: string; fix: string; scene?: string; layer?: string; t?: number; [k: string]: unknown };

/** JSON Schema of a component's props, as m3e-kit publishes it (vendor/m3e-kit/schemas.json). */
export type PropSchema = {
  type: 'number' | 'string' | 'boolean' | 'array';
  description?: string;
  default?: unknown;
  enum?: string[];
  minimum?: number;
  maximum?: number;
  'x-m3e-animatable'?: boolean;
  'x-m3e-token'?: string;
  'x-m3e-text'?: boolean;
};
export type ComponentSchema = { $id: string; title: string; description: string; properties: Record<string, PropSchema> };
export type Components = Record<string, ComponentSchema>;
