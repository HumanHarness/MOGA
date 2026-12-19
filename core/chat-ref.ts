export const CHAT_REF_KINDS = [
  'composition',
  'scene',
  'track',
  'layer',
  'asset',
  'component',
  'example',
  'template',
  'note',
  'reference',
  'media',
  'codebase',
  'code',
  'site',
  'document',
  'token',
  'rule',
] as const;

/** Something the person @-mentioned, or (focus) the tab they had open when they wrote. */
export type Ref = {
  kind: (typeof CHAT_REF_KINDS)[number];
  /** A codebase by its name; a code file as "<codebase>/<path>"; a site by its name. */
  id: string;
  scene?: string;
  /** The composition that contains the element or feedback. */
  composition?: string;
  label?: string;
  focus?: boolean;
  /** With kind layer: one node of the layer's graph (its id in the layer), picked by opening the layer in @. */
  node?: string;
  /** With node: one of its values (its attribute's name). */
  param?: string;
};
