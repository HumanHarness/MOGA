/** The element-only query used by Studio. A folder query returns a library listing. */
export const elementSearchInput = {
  type: 'object',
  required: ['kind', 'q'],
  properties: {
    kind: { const: 'element' },
    folder: false,
    q: { type: 'string', description: 'Words, e.g. "button bad", "卡片"' },
    composition: { type: 'string', description: 'Only things in or about this composition' },
    limit: { type: 'integer', minimum: 1, maximum: 500, description: 'Most results (default 20 with q, all without)' },
  },
} as const;

export type ElementHit = {
  kind: 'element';
  composition: string;
  id: string;
  name?: string;
  /** Its kind (text, image, rect, video, composition…), so a hit can be drawn as the timeline draws its track. */
  type?: string;
  /** The composition a composition element shows, so a hit takes that composition's icon and colour. */
  shows?: string;
  /** A group (an inline composition): its own colour label and icon, when it has them. */
  group?: { label?: string; icon?: string };
  /** Its JSON Patch path in the composition (what edit_elements takes); in a composition written in TSX, the ids from
   * the composition down (`/teaser/intro/sub`). */
  path: string;
  /** The file it is written in, when that is a component the composition places. */
  file?: string;
  /** The nested composition it is in, when it is in one. */
  in?: string;
  /** When it shows, in seconds on the composition's clock. */
  time?: string;
  /** It sits on a track of a track composition: a clip, as the Studio calls it there (a layer elsewhere). */
  clip?: true;
  /** Its words, when it has some. */
  text?: string;
  /** Where it matched: its own field (props.fill), or one it takes from its asset (asset ctaButton: props.tag). */
  matched: string[];
};

/** An element's own id: the last of its path when it is in a component the composition places. */
export const ownId = (e: Pick<ElementHit, 'id' | 'file'>): string => (e.file ? e.id.slice(e.id.lastIndexOf('/') + 1) : e.id);

/** The element of a composition named by its id, its name, or, once it is in a component the composition places, the id
 * it has there. */
export const hitNamed = <T extends Pick<ElementHit, 'id' | 'file' | 'name'>>(els: readonly T[], name: string): T | undefined =>
  els.find((e) => e.id === name) ?? els.find((e) => e.name === name) ?? els.find((e) => e.file && e.id.endsWith(`/${name}`));

/** Where a moment found by what is said in it is: a transcribed file's line (from transcript), a subtitle file's line
 * (subtitle), each with the file's path in the project; or a caption a composition shows (caption), with the
 * composition's name. start and end are seconds of that file, or on that composition's clock. */
export type SaidMoment = { from: 'transcript' | 'subtitle' | 'caption'; file: string; start: number; end: number };

/** A moment found by what is said in it (search kind said): the line, its ref (lookup opens it with the lines around it
 * and where it is heard), and where it is. */
export type SaidHit = { kind: 'said'; id: string; ref: string; title: string; address: string; detail?: string; moment: SaidMoment; score?: number };
