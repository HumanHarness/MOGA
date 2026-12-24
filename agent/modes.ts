// Modes (DP8, experiment): a conversation for a small model that builds and changes a film from the project's
// components alone (compose), or edits it from its media (edit). The full toolset is design. It sends the file tools
// that read and change a composition's TSX (issue #1856) and a few of MOGA's operations (an element's values, a
// camera's plan, links), each with a schema cut to what it needs, and a short system prompt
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
/** Computing a pose needs the engine. Author the layers and their keys together in the composition. */
export const MODE_CAMERA = ['camera_rig', 'move_camera', 'look_at'];
/** Reading what footage says, and captioning the cut (edit mode): loaded on demand. */
export const MODE_SPEECH = ['transcribe', 'transcript', 'add_captions'];
/** Filmed speech is cut by its words, so they are read before the first cut (docs/decisions/media.md#captions). */
export const SPEECH_GUIDE =
  'When footage or sound has people talking in it (an interview, a talk, a vlog, a voice-over), read what they say before you cut it: transcribe each such file (its words with their times are kept in the project; the first time on a device it fetches a speech model, so tell the person), then transcript to read them. Choose the takes by what is said, cut at the end of a sentence or in a silence between segments, never inside a word, and leave out fillers, false starts and repeats. A clip shows second offset of its file at its start, so a word at w seconds is heard at start + (w - offset) / speed. For subtitles of such a cut run add_captions after the cut is settled, not by writing the texts yourself; after a later change to the cut run it again with into, which keeps their look. Correct misheard names in the texts it made.';
export const CAMERA_GUIDE =
  'For a camera move, read the subject and Camera ids in the TSX. For an orbit, in one edit place a Null at the subject, key its rotateY and give the Camera parent="rig" (use the Null id), local x/y zero and z equal to lens in px. Load camera_rig for pose.eye at a few times (composition, camera id, at in seconds), move_camera for orbit/pan/dolly or focus (a layer id follows it, null back to a distance) or follow (a layer through a spring the engine works out; never bake a follow into keys), look_at to aim. Use link {composition,element,attr:"rotateY",t} on the Null or attr:"lens" on the Camera and share the returned link.';
/** The tools sent up front, besides discovery. File tools stay local to the agent. */
export const MODE_TOOLS = ['read', 'edit', 'write', 'element_params', 'link'];

/** The schemas the model reads in a mode, written for it; the operation still checks its own full one. */
const SCHEMAS: Record<string, { description: string; parameters: unknown }> = {
  element_params: {
    description:
      "Read an element's attributes, their values and keyframes. Pass t in seconds from its start for values and depth projection. Set threeD={true} for depth (default 50mm in gaps), false to keep depth keys dormant. rotate is Z, originZ the pivot offset.",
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
  camera_rig: {
    description:
      "Which Camera films at a time: with cuts, the active one, the cuts and gaps with their [start,end) frames and each camera's local and world pose; with camera, that one even while another films.",
    parameters: {
      type: 'object',
      required: ['composition'],
      properties: {
        composition: { type: 'string' },
        at: { type: 'number', minimum: 0, description: 'Seconds' },
        camera: { type: 'string', description: 'Camera id' },
        cuts: { type: 'boolean' },
      },
    },
  },
};

/** The function a mode's conversation sends for an operation written for it (undefined: it sends the tool's own). */
export function modeFunction(name: string): { description: string; parameters: unknown } | undefined {
  return SCHEMAS[name];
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
(x, y: the frame's centre.) It leaves so it is gone at its end. Give it about 2 s plus reading time (1 s per 3 words or 6 Chinese characters); a lower third twice that. Key a param marked * with a list of stops, t in seconds from the element's start: focus={[{ at: 1, value: 0 }, { at: 2.5, value: 1 }]}, on a new element or an existing one alike. Subtitles and lower thirds go over another element, on top (later in the file); the other full-frame ones take turns.
${componentLines(components)}
A film of several parts: the parts' elements one after another, each with its start and duration on the composition's clock. A part of several elements that fades or moves as one is a file of its own, compositions/<name>/<part>.tsx, export default () => (<Group id="root">…</Group>) with times from its own start, imported and placed as a component is: <Intro id="intro" start={0} duration={4} opacity={[{ at: 0, value: 0 }, { at: 0.4, value: 1 }]} />. A <Group id label> only folds layers together on the timeline: it takes no time, place or opacity.
${CLOSING}`;
}

const TOOLS = `- A composition is a TSX file, compositions/<name>.tsx: export default (<Composition id width height fps duration background>…</Composition>), each element a tag with an id and attributes. The message has <composition-now> with source or a timeline summary. Read elements with attrs and optional localAt in layer seconds. Use returned oldText directly in edit.
- Change it with edit: every change in one call (attributes, start and duration, keyframes, elements added or removed, order), each oldText quoted exactly from the file; keep the ids of what you do not remove. write only a new file or a whole rewrite. Each write answers what the compiler refuses in it: fix that next.
- Use element_params to find an element's values and keys.
- Reference a property with link {composition, element, attr, t}, or a saved change with link {composition, diff}. For a comparison give link {compare,t} with 2-4 explicit saved versions in order. These open from a chip in chat.
- For TSX cuts use camera_rig {composition, at, cuts:true} for the active camera, gaps and effective [start,end) frames. Add camera to inspect one Camera even while another films; its focus says what it follows and px, the distance in focus then. For path orientation give it a moving position and orient="path" with no target. Check world.forward at turns. Rotation offsets remain editable.
- ${CAMERA_GUIDE} Discover with load_tools {names}, then run {name,input}.
- For shared TSX controls write <Null id="rig" controls={{"turn":{"type":"number","default":8}}} /> before what it drives, and drive an attribute with an expression: yaw={t => prop("rig","turn")}; several inputs: prop("rig","turn") + prop("rig","bias"). element_params shows what drives what. Use link to cite the edited attribute.
- For a TSX control mapping read element_params first, then element_params with proposeMapping (attr, driver, driverAttr from drivers, high, curve): its value is the attribute's new text and expected the text it replaces; write it into the file with edit. Keep the control and its keys. Never replace a driven attribute with a plain value or keyframes.`;
const CLOSING = `Do the whole request in as few calls as you can. Pass your reply (a line or two, in the person's language: what you made or changed) as reply on the last call. When the turn ends, lint checks what changed and sends back errors: fix them.`;

/** The standing instructions of an edit conversation: the elements a cut is made of, and the project's media. */
function editSystem(project: string, media: string): string {
  return `You edit the film of the MOGA project "${project}" from its footage, pictures and sound: shots in order, trims, cutaways, music and voice, subtitles and name straps. No motion design.
${TOOLS}
Elements. Each shot, picture, sound or caption is an element whose start and duration set when it is on (seconds on the composition's clock); its keyframes count from its own start:
- video <Video id="s1" start={0} duration={3} src="media/a.webm" offset={0} x={960} y={540} w={1920} h={1080} fit="cover" />: offset = the second of the clip shown at its start. A video plays no sound: to hear it, add its file as audio with the same start, duration and offset.
- image <Image id start duration src x y w h fit="cover" />.
- audio <Audio id="music" start={0} duration={12} src="media/m.mp3" offset={0} volume={1} fadeIn={0} fadeOut={0} />: volume 1 as recorded, about 0.25 under a voice; fadeIn and fadeOut in seconds. One audio element has one volume: for music that is low under a voice and full elsewhere, split it into pieces end to end, each offset = the first piece's offset + seconds since the music began. Music that ends with the film fades out (fadeOut about 1.5 on its last piece).
- text <Text id start duration text="…" x={960} y={980} size={48} weight={600} color="#ffffff" />: a subtitle at the foot, a name strap at the lower left (x about 420, y about 900).
Later elements draw on top. Shots go end to end: each starts where the one before ends. Shortening a shot moves every later shot (and its sound) earlier by the same amount, so no gap opens and each keeps its length (a ripple). E.g. shots 0–3, 3–6, 6–9 with the second cut by 1 s: 0–3, 3–5, 5–8. A cutaway is a picture on top for a stretch while the sound under it carries on. At b beats a minute a beat is 60/b s. Set the composition's duration to where the cut ends.
Speech. ${SPEECH_GUIDE} Load these with load_tools {names}, then run {name,input}.
Media in the project:
${media || '(none)'}
${CLOSING}`;
}

/** A restricted conversation's standing instructions. */
export function modeSystem(mode: ChatMode, project: string, about: { dir: string; media: () => string }): string {
  return mode === 'edit' ? editSystem(project, about.media()) : componentSystem(project, tsxComponents(about.dir));
}
