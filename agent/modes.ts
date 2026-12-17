// Modes (DP8, experiment): a conversation for a small model that builds and changes a film from the project's
// components alone (compose), or edits it from its media (edit). The full toolset is design. It sends a subset of MOGA's
// operations (read a composition or an element's values, write a composition whole in TSX, change elements), each with
// a schema cut to what placing components, keying what they expose and timing them needs, and a short system prompt
// that lists the components, so a turn reads a few thousand tokens instead of tens of thousands and has fewer ways to
// go wrong. Everything else (look, search, files, presets, taste, feedback) is out of reach. Compositions are TSX
// files (issue #1375).
import { mappingInput } from '../core/mapping-input.ts';
import { tsxComponents, type TsxComponent } from '../ops/tsx-components.ts';

/** compose: build from the project's motion components; edit: cut it from its footage, pictures and sound (no code,
 * shapes or motion). Without a mode a conversation designs, with every operation. */
export const MODES = ['compose', 'edit'] as const;
/** A mode as saved before the rename (lite, cut), read as its new name. */
export const modeOf = (m: unknown): ChatMode | undefined => (m === 'compose' || m === 'lite' ? 'compose' : m === 'edit' || m === 'cut' ? 'edit' : undefined);
export type ChatMode = (typeof MODES)[number];
/** The operations a mode's conversation sends, and nothing else. */
export const MODE_TOOLS = ['get_composition', 'element_params', 'put_composition', 'edit_elements', 'add_null', 'link_value', 'link'];
const EASE = '{md.sys.motion.spring.standard.spatial.default}';

const time = { type: ['number', 'string'], description: "Seconds on the clock of the element's parent" };
/** The schemas the model reads in a mode, written for it; the operation still checks its own full one. */
const SCHEMAS: Record<string, { description: string; parameters: unknown }> = {
  element_params: {
    description: "Read an element's attributes, their values and keyframes. Pass t for values at a time in seconds from its start.",
    parameters: {
      type: 'object',
      required: ['composition', 'element'],
      properties: {
        proposeMapping: mappingInput,
        composition: { type: 'string' },
        element: { type: 'string' },
        t: { type: 'number', minimum: 0 },
        stops: { type: 'boolean' },
      },
    },
  },
  edit_elements: {
    description: 'Change existing elements, all of them in one call: attributes (null removes one), start and end, keyframes.',
    parameters: {
      type: 'object',
      required: ['composition', 'elements'],
      properties: {
        composition: { type: 'string', description: 'Composition name' },
        elements: {
          type: 'array',
          items: {
            type: 'object',
            required: ['element'],
            properties: {
              element: { type: 'string', description: 'Element id' },
              order: { enum: ['front', 'forward', 'backward', 'back'] },
              mapping: mappingInput,
              props: {
                type: 'object',
                description:
                  'Attributes by name. For TSX Camera use {orient:"path",target:null}, {orient:null,target:[x,y,z]}, or both null for manual rotation.',
              },
              start: time,
              end: time,
              keyframes: {
                type: 'object',
                description: `Per attribute its stops, t in seconds from the element's start: { "focus": [{ "t": 1, "v": 0 }, { "t": 2.5, "v": 1 }] }; ease defaults to ${EASE}; null clears`,
              },
            },
          },
        },
      },
    },
  },
  put_composition: {
    description: 'Write a composition whole, in TSX: to add or remove elements, write the file again with them. Lint checks it when the turn ends.',
    parameters: {
      type: 'object',
      required: ['name', 'tsx'],
      properties: { name: { type: 'string', description: 'Composition name' }, tsx: { type: 'string', description: 'The whole file' } },
    },
  },
  get_composition: {
    description: 'Read a composition in full, or one element of it.',
    parameters: {
      type: 'object',
      required: ['name'],
      properties: {
        name: { type: 'string', description: 'Composition name' },
        element: { type: 'string', description: 'Element id' },
        cameras: { type: 'boolean', description: 'Read Camera layers, cuts, local.orient, local.target and world.forward' },
        frame: { type: 'integer', minimum: 0 },
      },
    },
  },
};

/** The function a mode's conversation sends for an operation (undefined: not one it sends). */
export function modeFunction(name: string, mode: ChatMode = 'compose'): { description: string; parameters: unknown } | undefined {
  const f = SCHEMAS[name];
  // an edit has no components: its attributes are the element's own (src, offset, volume, text …)
  if (mode !== 'edit' || name !== 'edit_elements' || !f) return f;
  return JSON.parse(JSON.stringify(f).replace('e.g. { \\"title\\": \\"Hi\\", \\"side\\": \\"right\\" }', 'e.g. { \\"text\\": \\"Hi\\", \\"volume\\": 0.25 }'));
}

const first = (s = '') => s.split(/(?<=\.)\s/)[0] ?? s;
/** One line per component: its tag, the file it is imported from, what it is, then its params (=default, * keyable). */
export function componentLines(components: TsxComponent[]): string {
  return components
    .map((c) => {
      const params = Object.entries(c.params).map(([k, p]) => {
        const d = p.default !== undefined && typeof p.default !== 'object' && p.default !== '' ? `=${JSON.stringify(p.default)}` : '';
        return `${k}${p.type === 'number' ? '*' : ''}${d}`;
      });
      return `- <${c.tag}> from "${c.from}": ${first(c.description)} params: ${params.join(', ')}`;
    })
    .join('\n');
}

/** The standing instructions of a compose conversation. */
function componentSystem(project: string, components: TsxComponent[]): string {
  return `You build and change the film of the MOGA project "${project}" from its motion components.
${TOOLS}
Components. A component is one element over the whole frame; its motion is built in. Import it at the top of the file, then place it with its words, when it is on, and its params:
import TitleCard from "@moga/motion/title-card.tsx";
<TitleCard id="title" start={0} duration={4.5} title="…" x={960} y={540} />
(x, y: the frame's centre.) It leaves so it is gone at its end. Give it about 2 s plus reading time (1 s per 3 words or 6 Chinese characters); a lower third twice that. Key a param marked * with a list of stops, t in seconds from the element's start: focus={[{ at: 1, value: 0 }, { at: 2.5, value: 1 }]}; on an existing element, edit_elements keyframes. Subtitles and lower thirds go over another element, on top (later in the file); the other full-frame ones take turns.
${componentLines(components)}
A film of several parts: one <Group id start duration> per part, end to end, each holding its elements (their times count from the group's start); a part fades in with opacity={[{ at: 0, value: 0 }, { at: 0.4, value: 1 }]} on its group.
${CLOSING}`;
}

const TOOLS = `- A composition is a TSX file: export default (<Composition id width height fps duration background>…</Composition>), each element a tag with an id and attributes. The message has <composition-now> with the file as it is: trust it.
- Reference a property with link {composition, element, attr, t}, or a saved change with link {composition, diff}. For a comparison give link {compare,t} with 2-4 explicit saved versions in order. These open from a chip in chat.
- Choose driver and driverAttr together from drivers for an earlier numeric instance input. curve can be linear, quad, smooth, step or four Bézier coordinates. Keep the curve unless requested.
- For TSX cuts use get_composition {name, cameras:true, frame} for active id, gaps and effective [start,end) frames. Use element to inspect one Camera even while another films. Target its id with edit_elements. For path orientation use a moving position and props {orient:"path",target:null}. Check world.forward at turns. Rotation offsets remain editable.
- For an orbit in TSX put a Null at the subject, key its rotateY and parent a Camera to it with local x/y zero and z equal to lens in pixels. scaleZ changes the orbit radius. Link to the Null’s rotateY at a key frame.
- For shared TSX controls, add_null with controls (type and default), inspect element_params, then link_value with element, attr and source {element, attr}. For several inputs use expression e.g. prop("rig","turn") + prop("rig","bias"). Keep keys, pass expected when replacing a link. Use link to cite the edited attribute.
- For TSX control mappings read element_params first. Apply requested edits directly with edit_elements. Use proposeMapping only when the user asks for a preview. To change the output range preserve the control and its keys: pass mapping with attr, high and expected in edit_elements (or proposeMapping in element_params for a preview). Never replace a driven attribute with props or keyframes.
- Use element_params to find an element's values and keys. Use edit_elements to change, time or key existing elements, every change in one call.
- To add or remove elements, write the file again with put_composition (name, tsx: the whole file), keeping every element you do not change as it is.`;
const CLOSING = `Do the whole request in as few calls as you can. Pass your reply (a line or two, in the person's language: what you made or changed) as reply on the last call. When the turn ends, lint checks what changed and sends back errors: fix them.`;

/** The standing instructions of an edit conversation: the elements a cut is made of, and the project's media. */
function editSystem(project: string, media: string): string {
  return `You edit the film of the MOGA project "${project}" from its footage, pictures and sound: shots in order, trims, cutaways, music and voice, subtitles and name straps. No motion design.
${TOOLS}
Elements. Each shot, picture, sound or caption sits in a <Group id start duration> that sets when it is on (seconds on the composition's clock); what it holds counts from the group's start:
- video <Group id="s1" start={0} duration={3}><Video id="s1-v" src="media/a.webm" offset={0} x={960} y={540} w={1920} h={1080} fit="cover" /></Group>: offset = the second of the clip shown at the group's start. A video plays no sound: to hear it, add its file as audio in a group with the same start and duration, and the same offset.
- image: <Image id src x y w h fit="cover" />, in a group as a video is.
- audio <Group id="music" start={0} duration={12}><Audio id="music-a" src="media/m.mp3" offset={0} volume={1} fadeIn={0} fadeOut={0} /></Group>: volume 1 as recorded, about 0.25 under a voice; fadeIn and fadeOut in seconds. One audio element has one volume: for music that is low under a voice and full elsewhere, split it into pieces end to end, each offset = the first piece's offset + seconds since the music began. Music that ends with the film fades out (fadeOut about 1.5 on its last piece).
- text <Text id text="…" x={960} y={980} size={48} weight={600} color="#ffffff" />, in a group: a subtitle at the foot, a name strap at the lower left (x about 420, y about 900).
Later elements draw on top. Shots go end to end: each starts where the one before ends. Shortening a shot moves every later shot (and its sound) earlier by the same amount, so no gap opens and each keeps its length (a ripple). E.g. shots 0–3, 3–6, 6–9 with the second cut by 1 s: 0–3, 3–5, 5–8. A cutaway is a picture on top for a stretch while the sound under it carries on. At b beats a minute a beat is 60/b s. Set the composition's duration to where the cut ends.
Media in the project:
${media || '(none)'}
${CLOSING}`;
}

/** A restricted conversation's standing instructions. */
export function modeSystem(mode: ChatMode, project: string, about: { dir: string; media: () => string }): string {
  return mode === 'edit' ? editSystem(project, about.media()) : componentSystem(project, tsxComponents(about.dir));
}
