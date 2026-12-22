// Colour interpretations (docs/decisions/colour.md section 5): what a file was recorded in when its tags do not say, by
// a stable id (`slog3-sgamut3cine`) kept with the file in the project's media table (library/media.json `colour`). The
// engine owns them (engine/src/colour/camera.rs `INTERPRETATIONS`, the curves and gamuts); this list is its ids, makers
// and names, which a Rust test holds to the engine's, for the operations and the Studio that cannot read Rust.
import list from './colour-interpretations.json' with { type: 'json' };

export type ColourInterpretation = { id: string; maker: string; name: string };

export const INTERPRETATIONS: readonly ColourInterpretation[] = list;
export const INTERPRETATION_IDS: readonly string[] = list.map((i) => i.id);

/** The interpretation saved as `id`, if there is one. */
export const interpretation = (id: string): ColourInterpretation | undefined => list.find((i) => i.id === id);

/** What names a colour configuration's space where an interpretation's id goes (engine/src/colour.rs CONFIG_SPACE). */
export const CONFIG_SPACE = 'ocio:';

/** A space of the config, or undefined for a built-in interpretation's id. */
export const configSpaceOf = (colour: string | undefined): string | undefined =>
  colour?.startsWith(CONFIG_SPACE) ? colour.slice(CONFIG_SPACE.length) : undefined;

/** A look as a page that draws a file's frames itself is handed it (media_look; the web version's reference preview):
 * the key its table is kept under, whether a video is read as a camera's code values, and a colour configuration's
 * table as .cube text (a built-in interpretation's is fetched by its key, its id). */
export type PageLook = { key: string; camera: boolean; cube?: string };
