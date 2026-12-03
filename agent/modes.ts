// Chat modes (DP8): a chat started for one craft, motion design or editing footage, gets that craft's tools sent up
// front, a short brief of what a professional in it weighs and in which order, and the recipes it can call listed as
// function signatures in the system prompt. A chat without a mode works on anything, as before.
import { recipes, signature, type RecipeMode } from '../ops/recipes.ts';

export type ChatMode = 'motion' | 'edit';
export const MODES: ChatMode[] = ['motion', 'edit'];
/** How many recipes the system prompt lists by signature; past it, search finds them. */
const LISTED = 12;

/** Operations each mode sends from the start, on top of the core ones (toolset.ts). */
export const MODE_TOOLS: Record<ChatMode, string[]> = {
  motion: ['use_recipe', 'new_composition'],
  edit: ['sequence', 'use_recipe', 'new_composition', 'add_sound'],
};

/** What a professional in the craft decides, in the order they decide it; said once, in the system prompt. */
const BRIEF: Record<ChatMode, string> = {
  motion: `Mode: motion design. Work as a motion designer, deciding in this order:
1. Message and hierarchy: one idea per beat; know what the eye reads first, second and third, and make that the order of size, weight, contrast and arrival.
2. Timing: a beat holds as long as its words take to read (about 3 words or 6 Chinese characters a second, plus 0.6 s; never under 1.5 s). On music, land arrivals on beats (meta.bpm, times like "4b").
3. Layout: everything in the title-safe area (5 % margins), on shared edges and even gaps (align and distribute, never pixels you work out).
4. Motion language: entrances ease out and arrive one after another (0.1–0.2 s apart, never on the same frame), leading with the largest thing; exits are quicker than entrances and go in reverse; one family of presets per film; overshoot only on small things moving through space, never on opacity or colour.
5. Continuity: every transition is motivated; what leaves and what arrives share a position, colour or direction.
6. Holds breathe (breathe, or a slow drift): nothing sits dead for more than about three seconds.
Three instructions work on any element's motion, set with edit_elements, instead of keys by hand: follow { of, delay } (a part trails its leader: overlap, follow-through, a label riding its card), stretch (squash and stretch from its own speed: a ball, a card landing) and wiggle { freq, amp } (handheld, idle life).
Recipes are these decisions already made and tested. When a request is one of them (a title, a lower third, a list, a quote, an end card), call use_recipe with its params instead of placing elements and keys yourself, one call per recipe; put several in a row by starting each at the last one's end (each answer gives it). Then change what the person asks with edit_elements on the ids it answers with.
A request with several parts takes a call for each: give reply only with the call that does the last part.`,
  edit: `Mode: video editing. Work as an editor cutting footage, deciding in this order:
1. Story: what each shot is for (establish, speak, show, react, close). Pick shots by their descriptions (search kind media) and use the part that does the job (in, dur or out), not the whole file.
2. Rhythm: a cut lasts as long as its content needs: a sentence for speech, 1–2 beats for a montage on music. On music, cut on the beat (snap with the bpm). Vary lengths; open and close on a longer shot.
3. Sound leads the picture: never cut speech mid-word. A J-cut (lead) brings the next speaker in early, an L-cut (lag) lets a line finish over the next picture. Music sits under speech (duck 0.2–0.3) and fades out at the end; every cut sound gets a short fade (sequence does it).
4. Cutaways (B-roll, overlays) cover a jump in an interview or show what is being said, while the speech under them runs on.
5. Transitions: a cut by default; a dissolve only for time passing or a change of place.
6. Text: a lower third the first time a speaker appears, subtitles for speech, all in the title-safe area.
Cut with sequence, one call per change: shots in order to lay out a cut; change to trim, reorder or remove (the rest ripples, there are never gaps); overlays for cutaways; music for the bed. Its answer is the edit list: trust it, do not read the composition again to check. Titles, lower thirds, subtitles and picture-in-picture are recipes (use_recipe), built over the cut.
A request with several parts (a cut, then a lower third) takes a call for each: give reply only with the call that does the last part.`,
};

/** The mode's part of the system prompt: its brief, then the recipes it can call as signatures. */
export async function modeNote(mode: ChatMode | undefined, projectDir: string, repo: string): Promise<string> {
  if (!mode) return '';
  let list: string[] = [];
  try {
    list = (await recipes(projectDir, repo))
      .filter((r) => r.recipe.mode === mode || r.recipe.mode === ('any' satisfies RecipeMode))
      .map((r) => `${signature(r.name, r.recipe)}: ${r.recipe.description.split(/(?<=\.)\s/)[0]}`);
  } catch {
    // a broken recipe in the project leaves the list out; list_recipes says which
  }
  // a library, not a tool list: the first ones as signatures, the rest found with search (kind recipe) when there are many
  const shown = list.slice(0, LISTED);
  const more = list.length - shown.length;
  return [
    BRIEF[mode],
    ...(list.length
      ? [
          '<recipes call="use_recipe { composition, recipe, params, at?, id? }">',
          ...shown,
          ...(more ? [`…and ${more} more: search kind recipe with words`] : []),
          '</recipes>',
        ]
      : []),
  ].join('\n');
}
