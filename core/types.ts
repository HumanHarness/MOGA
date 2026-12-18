// The MOGA document model (DP1). These types describe the JSON files in a project and what compile() makes of them.
import type { CompositionIcon, Label } from './labels.ts';
import type { FeedbackTime, Target } from './feedback-targets.ts';
import type { Placed } from './feedback-place.ts';

/** Seconds (2.5), frames ("75f") or beats ("4b", needs meta.bpm). */
export type Time = number | string;
/** A literal, or a "{token.path}" reference. */
export type Value = string | number | boolean | null | undefined;
export type Props = Record<string, Value | Record<string, Value>>;
export type Spring = { stiffness: number; damping: number };
/** A spring by feel: bounce (-1 to 1; above 0 it swings past, below 0 it creeps in) and perceived duration in seconds. */
export type FeltSpring = { bounce: number; dur: number };
/** A cubic-bezier ease, like CSS cubic-bezier(x1, y1, x2, y2) and an editor's speed curve, over dur seconds (on a
 * keyframe, by default the time to its stop). */
export type Bezier = { bezier: [number, number, number, number]; dur?: number };
/** A named curve from Anime.js over a duration (seconds): "out(3)", "inOutQuad", "outBack(1.4)", "steps(8)", "irregular(12, 1, 7)", "linear(0, 0.6 30%, 1)". */
export type Curve = { curve: string; dur: number };
export type Ease = string | Spring | FeltSpring | { linear: number } | Bezier | Curve;

/** A hand-keyed move. from/to: a value, a token, or "+N"/"-N" relative to the layer's resting prop (as in a preset). */
export type Segment = {
  prop: string;
  from?: Value;
  to: Value;
  at?: Time;
  ease?: Ease;
  dur?: number;
};
/** What a motion preset is for. The rules audit each role differently (exits faster, no overshoot on effects…). */
export type MotionRole = 'enter' | 'exit' | 'emphasis' | 'hold' | 'progress';
/** One step of a preset. from/to: a value, a token, or "+N"/"-N" relative to the layer's resting prop; to omitted = the resting prop. */
export type MotionStep = {
  prop: string;
  from?: Value;
  to?: Value;
  at?: Time;
  ease?: Ease;
  dur?: number;
};
/** A named motion template from the project's style: which props move, with which spring, relative to where the layer rests. */
export type MotionPreset = {
  role: MotionRole;
  description?: string;
  steps: MotionStep[];
};
/** Numbers the motion rules check (a style sets them, TASTE.md adjusts them). Pixels are for a 1080-pixel-tall frame. */
export type MotionLimits = {
  /** Largest swing past the target, as a fraction of the move, per role. */
  overshoot: Record<MotionRole, number>;
  /** Longest settle time in seconds, per role. */
  settle: Record<MotionRole, number>;
  /** Fastest an edge may travel, px/s. A craft floor: a taste can lower it, never raise it. */
  maxSpeed: number;
  /** Two entrances of different layers start at least this many seconds apart. */
  minStagger: number;
};
/** A layer using a preset: when, and optionally how far ("by" replaces N in the preset's relative "+N"/"-N" values). */
export type MotionUse = { use: string; at?: Time; by?: number };
/** Where a stagger starts: the first or last unit, the centre, the edges (outside in), a seeded random order, a unit's index, or a point [x, y] as fractions of the group's box. */
export type StaggerFrom = 'first' | 'last' | 'center' | 'edges' | 'random' | number | [number, number];
/** How a group replaces the group before it. blur: the outgoing group defocuses while the next one comes into focus over it. iris: the next group opens in a circle from the centre. */
export type TransitionType =
  | 'cut'
  | 'fade'
  | 'push'
  | 'zoom'
  | 'blur'
  | 'iris'
  | 'ink'
  | 'slide'
  | 'cover'
  | 'uncover'
  | 'cube'
  | 'flip'
  | 'split'
  | 'clock'
  | 'wipe'
  | 'zoom-through';
export type Transition = { type: TransitionType; dur?: Time };
/** What each transition does on the frame, as the stage paints it (runtime/runtime.ts): what the agent is told. */
export const TRANSITIONS: Record<TransitionType, string> = {
  cut: 'none: the next composition replaces the last at its start',
  fade: 'the next composition, background and all, fades in (opacity 0 to 1) over the last one; a light ground fading over a dark one reads as a wash of that colour',
  push: 'the next composition slides in from the right across the full width while the last one moves a third of the width left',
  zoom: 'the next composition grows from 92 % and fades in over the last one, which scales up 12 %; its background shows as a slightly smaller block at first',
  blur: 'the last composition defocuses and washes out over the first half; after a beat of empty ground the next arrives from a blur, drifting in from the right',
  iris: 'the next composition opens in a circle from the centre over the last one',
  ink: 'the last shot defocuses and burns out to white; after a white beat the next pulls back from 1.8x, already sharp (the one that flashes white on purpose)',
  slide: 'PowerPoint Push: both shots travel a full width left together, the next pushing the last out, motion-blurred as they move',
  cover: 'the next slides in from the right over the last, which holds and dims a little under it, motion-blurred as it moves',
  uncover: 'the last slides away to the left, on top, uncovering the next already in place under it, motion-blurred as it moves',
  cube: 'Keynote Cube: the two shots are faces of a box that turns a quarter to the left, pulling back a little mid-turn',
  flip: 'the shot turns over like a card about its vertical axis, the next on its back, dipping away at the edge-on moment',
  split: 'PowerPoint Split: the next opens from a vertical line in the middle outward to both sides',
  clock: "PowerPoint Clock: a hand sweeps round from 12 o'clock and the next shot fills in behind it",
  wipe: 'the next is wiped on from the left behind a soft edge a tenth of the frame wide',
  'zoom-through': 'the camera flies through the last shot (it swells and blurs out) into the next, which settles from small out of a blur',
};
/** video: a clip from media/ or a linked video by its absolute path (props src, in = clip seconds at start, start = element seconds it begins, rate, fit). Its own sound plays with it, in the Studio and in renders, at volume (1 = as recorded; keyframe volume for a curve; fadeIn, fadeOut in seconds); muted: true silences it, as does a rate other than 1 or a keyframed in. To fast-forward a wait, key in linearly (to: in + extra seconds, ease linear, dur): the clip then plays 1 + extra / dur times as fast. */
/** shape: a box (fill, radius, stroke) with no path; or an SVG path (props d, in a w × h box), or the path of a kind (ellipse, polygon with sides, star with sides points and inner radius 0–1, corners rounded by radius px; core/shapes.ts), stroked with stroke / strokeWidth and filled with fill; draw (0–1) is how much of the stroke shows from drawStart (0–1), as Anime.js createDrawable: key draw from 0 with the draw-in preset to draw a line on. In a depth space, points ([x, y, z] each, from the element's x, y, z) make it a line through the space instead, a smooth curve through them drawn piece by piece at each piece's own depth, so it passes behind one element and in front of another; draw and drawStart grow it along its length or send a stroke down it (runtime/depth.ts). */
/**
 * composition: another composition of the project, nested as one layer (a precomp). props composition = its name;
 * w, h = the box it is drawn in (default: its own size, so scale 1 shows it pixel for pixel); fit = contain (default),
 * cover or fill when the box's shape differs from the composition's; in = its seconds at the layer's start, start =
 * seconds into the element it begins, rate = playback speed, loop = start over at its end, hold = stay on its last frame (else it is gone after its end);
 * crop = { x, y, w, h }: only that region of it shows (its own pixels), fitted into the box; radius rounds the box. The nested composition keeps its own size, frame rate, groups, camera and seed; it paints
 * its own background, unless its meta.background is "transparent".
 * An element of type composition with `elements` instead is a group: an inline composition at the outer one's size and
 * frame rate, with its own time window, camera, background and the transition that brings it in.
 */
/** rect: the old name of a shape with no path, read as one.
 * adjustment: grades everything drawn before it in its composition, ground included (After Effects' adjustment layer):
 * exposure, contrast, saturation, temperature, tint, curve and a .cube LUT (lut, lutMix), mixed in by its opacity
 * (core/grade.ts). It covers the whole frame and has no box of its own. */
export type LayerType = 'text' | 'rect' | 'image' | 'video' | 'audio' | 'component' | 'shape' | 'composition' | 'code' | 'html' | 'adjustment';

/** Layout checks a layer opts out of, each with the reason a reviewer reads (e.g. "the sheet slides over the list"). */
/** Rules a layer opts out of, each with the reason a reviewer reads. together: it enters with another layer on purpose (both say so), e.g. mirrored cards of one stagger wave. */
export type LayoutAllow = {
  overlap?: string;
  /** text meant to run out of its box or card, cropped on purpose (a word bigger than the card it slides behind) */
  overflow?: string;
  crowded?: string;
  together?: string;
  /** Why it may sweep right past the camera (depth/lens-sweep): a shape that rushes at the lens on purpose. */
  lens?: string;
};
/** Where a copy came from: the project (its id and name then), the item's name there, and its version when copied. */
export type Origin = {
  project: string;
  projectName?: string;
  name: string;
  version?: string;
};
export type Asset = {
  /** Set on a copy taken from another project (ops/exchange.ts). */
  from?: Origin;
  description?: string;
  allow?: LayoutAllow;
  type: LayerType;
  props?: Props;
  anim?: Segment[];
  motion?: MotionUse[];
  preview?: { props?: Props; background?: string };
};
/**
 * A layer. x/y place its local anchorX/anchorY (px from the top left, defaults to box centre) in its parent. Besides w, h, opacity, scale and rotate, every layer takes z (depth: stacking order and, with a camera
 * aperture, depth-of-field blur) and blur (px, screen space). Text layers also take font (sans | serif | mono | flex: Google Sans Flex, variable, so fontWeight animates smoothly),
 * typed (0–1, the share of the text typed so far; hold: true keeps the untyped rest's space) and caret (true: a blinking caret after the text).
 * fixed: the layer stays put when the camera moves (a frame-locked overlay).
 * motionBlur: the layer streaks along the way it moves, like a camera shutter open for that many degrees of a frame
 * (true: 180°, as After Effects); the faster it moves the longer the streak, and at rest it is sharp.
 * clipX, clipY, clipW, clipH, clipR (props): the layer shows only inside that rounded box (world px), e.g. a ripple inside its button.
 * typing: the text types itself out from `at` at `cps` characters a second, each character landing within a frame of
 * its beat and fading in over 3 frames, the caret solid while typing (use it instead of keying `typed`).
 * clicks: this layer is a pointer that presses the named layer; its hotspot ([0, 0] top-left, the tip of an arrow,
 * to [1, 1]) must be inside that layer's box when the layer is pressed.
 * rect layers take fill, radius, and stroke (a colour) with strokeWidth (px) for an outline: a ring is a square rect with radius half its size.
 * html layers take src (a /sites/<name>/html/... piece of a captured page: its own markup, styles and fonts), w (scales
 * it, keeping its proportions), h (crops it) and build (seconds: from then its blocks enter one after another, each
 * rising 24 px and fading in over 0.5 s, buildGap s apart, 0.12 by default), so a page part assembles itself.
 * on: this layer is pinned to the named layer's edge or corner (a badge on an avatar): it may overlap it, but may hang
 * off it by at most half its own size.
 */
export type Layer = {
  id: string;
  /** What people and the agent call it (e.g. "标题"): unique in its composition, and usable wherever the id goes. */
  name?: string;
  use?: string;
  type?: LayerType;
  /** When it appears, in seconds ("12f", "4b") from its parent's start (default 0). Its own times (anim, motion, typing, path) count from here. */
  start?: Time;
  /** When it is gone, from its parent's start (default: when its parent ends). */
  end?: Time;
  props?: Props;
  anim?: Segment[];
  motion?: MotionUse[];
  idle?: boolean;
  bleed?: boolean;
  fixed?: boolean;
  motionBlur?: boolean | number;
  allow?: LayoutAllow;
  typing?: Typing;
  clicks?: string;
  hotspot?: [number, number];
  on?: string;
  path?: PathStop[];
  /** The element whose card this one is part of (runtime/depth.ts onCard): it turns, travels, scales and fades with
   * that element as one plane (that element's x, y, z, tiltX, tiltY, rotate, scale and opacity, as moved from where it
   * rests), keeping its own place on it, and is drawn in that element's depth, in element order. */
  card?: string;
  /** A group (type composition): the elements it holds, drawn in order (the last on top). */
  elements?: Layer[];
  /** A group's ground, painted under its elements (default: none, what is under it shows). */
  background?: string;
  /** A group's camera. */
  camera?: Camera;
  /** A nested composition's space (inline, or a composition element naming another composition: core/collapse.ts):
   * "shared" puts its elements into the space of the composition it is in (one depth order, that composition's camera),
   * so an element outside it can pass between them; its own camera, ground, transition and box are not drawn. A
   * composition element's resting x/y put the named composition's centre at that spot and its z sets it back, so each
   * shot stands at its own place in one world. Default
   * "flat": it is a frame of its own, one flat card in the outer space. */
  space?: 'flat' | 'shared';
  /** Its colour label: an inline composition's, as a named one's meta.label (with icon); any other element's layer
   * label colour on the timeline (default its kind's, KIND_LABEL). */
  label?: Label;
  /** The timeline's layer row switches (docs/decisions/timeline.md#row-header), kept by renders and exports as by the
   * preview. off: neither drawn nor heard. solo: while an element of the same list is solo, only the solo ones are drawn
   * and heard. muted: its sound (a video's own, a sound's, a nested composition's) is not heard. locked: the timeline's
   * operations refuse to change it (set_layers still unlocks it); it changes no frame. */
  off?: boolean;
  solo?: boolean;
  muted?: boolean;
  locked?: boolean;
  icon?: CompositionIcon;
  /** How a group replaces the group before it among its siblings (the one before keeps playing under it for dur). */
  transition?: Transition;
  /** A group whose parts play one after another (core/sequence.ts): their start and end follow from their order and
   * dur, as a line's number follows from the lines above it, so a part inserted or trimmed moves the rest. */
  sequence?: boolean;
  /** In a sequence: how long a part lasts (a group that is a sequence itself lasts as long as its parts). */
  dur?: Time;
  /** In a sequence: what this element sits over instead of taking a turn (a subtitle, a name strap, a cutaway, music):
   * a part's id and when it starts into that part (default 0); it lasts dur, or to the part's end. */
  attach?: { to: string; at?: Time };
  /** In a track composition (Doc.timeline "tracks"): the id of the track it is on (core/tracks.ts). */
  track?: string;
  /** In a layer composition: the group layer it is in (Doc.layer_groups), beside the others in it in element order. */
  layer_group?: string;
};

/**
 * A track of a track composition (docs/decisions/document-model.md, "Tracks"): a numbered row its elements sit on, one
 * at a time, whatever they are (a video, a picture, a sound, a composition). Tracks are listed bottom up and numbered
 * from 1 that way, never stored; a higher one draws on top. off leaves its pictures out of renders, muted its sound;
 * locked refuses every edit to its elements; sync (default true) says whether a ripple moves them.
 */
/** A track of a track composition: off (its elements neither drawn nor heard), solo (while any track is solo, only the
 * solo tracks' elements are drawn and heard), muted (its elements not heard), locked (the timeline operations refuse to
 * change what is on it), sync (false: ripples and inserts leave it alone). */
export type Track = { id: string; name?: string; off?: boolean; solo?: boolean; muted?: boolean; locked?: boolean; sync?: boolean };
/** A group layer of a layer composition (docs/decisions/timeline.md#group-layer): a timeline row that holds adjacent
 * layers (each names it as its `layer_group`), so they are dragged together and folded away. It draws nothing. */
export type GroupLayer = { id: string; name: string; label?: Label };

/**
 * A pointer's route, for a cursor drawn over a screen recording: where its centre must be (x, y, world px) at each
 * time (element-local). The pointer rests at a stop until it is time to go, then glides to the next on an ease-in-out
 * curve (slow, fast, slow), 0.4 to 0.8 s by distance and never more than 80 % of the gap, arriving at the stop's time.
 * x and y then come from the path, not from props or anim. Give a stop for every press, and none in between: each stop
 * is a place the pointer pauses.
 */
export type PathStop = { at: Time; x: number; y: number };
/** Cadenced typing: start time (element-local) and characters per second (default 14). */
export type Typing = { at?: Time; cps?: number };
/**
 * A composition's or a group's camera. x, y: the world point at the centre of the frame (default: the frame centre); zoom (1); roll
 * (degrees, clockwise: the frame turns about its centre, so the world is seen turned the other way);
 * focus: the z that is sharp, or "@<element>" to follow that element's z; aperture: blur (0: everything sharp).
 * motionBlur (shutter degrees, with a lens): every element streaks along the way it crossed the frame while the shutter was open.
 * lens (px, default 0): with a lens the composition is a depth space (core/depth.ts): every element is drawn in
 * perspective at its z (px, 0 = life size, larger = nearer, as in CSS), scale lens / (lens + camera z − z), nearer over farther,
 * and aperture is the blur of something infinitely far, growing as a lens blurs. Lowering the camera's z pushes it in.
 * Without a lens (0) the camera is flat: it pans and zooms, z orders (higher on top) and blurs by aperture px per unit away from focus.
 * Keyframed like a layer (anim, motion).
 */
export type Camera = { props?: Props; anim?: Segment[]; motion?: MotionUse[] };
/** A scene of a version 1 document: read once by migrate() (core/migrate.ts) into an element or a group, never written. */
export type Scene = {
  id: string;
  start: Time;
  end: Time;
  transition?: Transition;
  background?: string;
  camera?: Camera;
  layers?: Layer[];
};
export type CloseReason = 'resolved' | 'not_planned';

/**
 * A review comment on a moment, or on a stretch from t to `to`, optionally on one layer. verdict marks it as a case of
 * the person's taste: "good" (keep doing this) or "bad" (never again). Cases are what distill reads to propose taste
 * rules, and what an accepted rule is checked against. It is a view of a feedback record in the library (ops/feedback.ts):
 * `mark` says the record is a good or bad mark, which keeps a snapshot of what was judged.
 */
export type Note = {
  id: string;
  t: number;
  to?: number;
  text: string;
  author: string;
  /** Who wrote it: a person or an agent, whose account, on which device, in which program (ops/inbox.ts). */
  by?: Who;
  status: 'open' | 'resolved';
  closeReason?: CloseReason;
  resolution?: string;
  /** What it is on when that is not a composition: a library item as kind:name (ops/note-on.ts), e.g.
   * reference:media/clip.mp4, media:media/logo.png, asset:card, skill:storyboard. t..to are then the item's own seconds
   * (a video or a sound; 0 for one with no time) and region is in its own pixels. */
  on?: string;
  /** The element it is about (a nested composition: all of it); none: the moment, or the stretch t..to. */
  layer?: string;
  /** The elements it is about when it is about several (picked together, or inside a circled region). */
  layers?: string[];
  /** A track: every element showing the same asset (or the same inline element id). */
  track?: string;
  /** A region drawn on the frame, in composition pixels. */
  region?: { x: number; y: number; w: number; h: number };
  /** The frame as it was when the note was written, its region boxed (a stretch: its first and last), relative to the
   * project; kept with the note, seen with look { example }. None until it is rendered, just after the note is saved. */
  frames?: string[];
  verdict?: 'good' | 'bad';
  tags?: string[];
  /** What else it points at (@ in the Studio), each kind:id: element:<composition>/<id>, note:<id>, … */
  mentions?: string[];
  /** The vaguer note or example this one makes precise. */
  refines?: string;
  /** The change (commit) it is about: feedback written on a step of the history, which went to the agent. */
  about?: string;
  /** The conversation on the note: the agent's fixes (with the change each made) and the person's follow-ups. */
  thread?: NoteReply[];
  /** The person's verdict on the last fix: waiting for it, accepted, or rejected (the note is open again). */
  review?: 'waiting' | 'accepted' | 'rejected';
  /** What an accepted fix set, each with the value the person rejected: an agent may not set it back. */
  keep?: { path: string; rejected: unknown; accepted: unknown }[];
  /** Where it was said: its offset into the composition on screen, and the version (commit) it was said about. */
  /** Where it sits: seconds into its element (or, said about no element, into the composition it was said in: `in`, "" the top one), and the version it was said about. */
  anchor?: { offset: number; version: string; in?: string };
  /** Every change an agent made for it, and what the person made of each: the one kept is what fixed it. */
  attempts?: Attempt[];
  /** Kept for the batch a person hands an agent at once (hand_feedback): no agent sees it until then. */
  held?: boolean;
  /** Handed to the built-in agent (into its chat): no agent outside MOGA sees it. */
  toChat?: boolean;
  mark?: boolean;
  /** What it is about, by path from its composition (core/feedback-targets.ts). */
  targets?: Target[];
  /** Where it sits in time: following one of its targets, or fixed on its composition's clock. */
  time?: FeedbackTime;
  /** Where it is now, worked out when listed: its time, which targets are gone or rebuilt, whether it lapsed. */
  placed?: Placed;
};
/** One element feedback points at. */
export type WhereElement = {
  id: string;
  /** Its kind (text, image, video, component, composition…). */
  type: string;
  name?: string;
  /** JSON Pointer to it in compositions/<composition>.json, what edit_elements and JSON Patch take; in a composition
   * written in TSX, its file and the lines that write it (`compositions/<name>.tsx#L7-9`). */
  pointer: string;
  /** The nested compositions it sits in, outermost first ([] at the composition's top level). */
  nesting: string[];
  /** Its stretch on the film's clock (seconds). */
  start: number;
  end: number;
  /** Feedback on a stretch: the part of the stretch the element is in, on the film's clock (none when it is not in it). */
  inRange?: { start: number; end: number };
  /** The moment, or that part of the stretch, on the element's own clock, where its keyframes are (none when it is not
   * on screen then). */
  own?: { start: number; end?: number };
};

export type Where = {
  composition: string;
  /** The checkpoint the feedback was said on, when it was kept. */
  version?: string;
  /** On the film's clock (seconds), and the frame. */
  t: number;
  frame: number;
  to?: number;
  toFrame?: number;
  /** The nested composition on screen at t (its id) and t on its clock. */
  in?: { composition: string; t: number };
  /** One element alone: t on its own clock. */
  elementT?: number;
  /** What it is about: elements picked, a track, a region drawn on the frame, or whatever is on screen (frame). */
  about: 'elements' | 'track' | 'region' | 'frame';
  track?: string;
  /** In composition pixels. */
  region?: { x: number; y: number; w: number; h: number };
  /** The elements it is about (picked, the track's, or on screen then), the first WHERE_MAX in full. */
  elements: WhereElement[];
  /** Ids past the first WHERE_MAX. */
  more?: string[];
};

/**
 * One try at a piece of feedback: an agent's change that named it (the operations it ran took `feedback: [id]`), and the
 * person's verdict on it. Kept with the feedback as its record: which change fixed it, what the elements were before
 * and after (their fields, which are cheap to keep), and for the one kept a short clip of how it looked.
 */
export type Attempt = {
  /** When the person decided. */
  at: string;
  outcome: 'accepted' | 'rolled_back';
  /** The change, as versions: from..to is the agent's batch, commits the ones in it that named this feedback. */
  from: string;
  to: string;
  commits: string[];
  /** What the agent said it did (the commits' messages). */
  message: string;
  /** Each element the commits changed, field by field, before and after. */
  units: {
    id: string;
    fields: { path: string; before?: unknown; after?: unknown }[];
  }[];
  /** Why the person took it back. */
  why?: string;
  /** Values the person tuned before keeping it: what the agent set, and what the person set instead. */
  tuned?: Tuned[];
  /** The kept change as it looked, relative to the project (a short MP4 at the project's clip height). */
  clip?: string;
  /** The change that fixed it: the last kept one when the person marked the feedback resolved. */
  fixed?: boolean;
};
/** One value a person tuned on an agent's change before keeping it: the agent's value and theirs. */
export type Tuned = {
  unit: string;
  path: string;
  agent: unknown;
  person: unknown;
};
/** A feedback target and clock at the moment the person saw them. The tree names only its source and imports. */
export type FeedbackVersion = {
  composition: string;
  version: string;
  targets: Target[];
  time: FeedbackTime;
  tree?: Record<string, string>;
};
export type NoteReply = {
  closeReason?: CloseReason;
  /** Its own id, so two copies answering the same note at once both land (live sync merges the thread by id). */
  id?: string;
  author: 'person' | 'agent';
  /** Who exactly: whose account, which device, which program (ops/inbox.ts). */
  by?: Who;
  text: string;
  /** What else it points at, as a note's mentions (skill:<name>, media:<path>, …). */
  mentions?: string[];
  at: string;
  commit?: string;
  /** A person's decision about a version, separate from the change that fixed the feedback. */
  judgement?: FeedbackVersion & { tags?: string[]; selection?: 'use' | 'keep' | 'pass' };
  /** What it did to the note, when it did more than speak: resolved (fixed, or closed), opened again, a fix accepted. */
  status?: 'resolved' | 'open' | 'accepted';
};
/**
 * Who wrote a note or a reply. kind is the side (a person, or an agent working for one); user the account signed in
 * where it was written (several people on one project), device the computer or tab, client the program an agent runs
 * in (claude-code, codex) and chat the MOGA conversation it answered. Read state is kept per reader (ops/inbox.ts).
 */
export type Who = {
  kind: 'person' | 'agent';
  user?: { id: string; name: string };
  device?: { id: string; name: string };
  client?: string;
  chat?: string;
};
/**
 * A rule of a person's taste, written in TASTE.md (rules:) by hand or accepted from distill. It bounds one measured
 * feature of a layer (or of a scene, for scene.* features): max/min for numbers, not/only for names. cases are the
 * good and bad notes it came from ("<composition>#<note id>") with the value measured when it was accepted: a frozen
 * regression set, so an edit that loosens or tightens the rule past what the person said fails CI.
 */
export type TasteRule = {
  id: string;
  feature: string;
  max?: number;
  min?: number;
  not?: string[];
  only?: string[];
  /** Which layers it applies to: a layer type, and/or another feature within a range (e.g. text.size min 48: headlines). */
  where?: { type?: LayerType; feature?: string; min?: number; max?: number };
  severity: Severity;
  because?: string;
  cases?: RuleCase[];
};
export type RuleCase = {
  id: string;
  verdict: 'good' | 'bad';
  value: number | string;
};
export type Meta = {
  title?: string;
  width: number;
  height: number;
  fps: number;
  /** Seconds (or "300f", "64b") the composition lasts. */
  duration?: Time;
  bpm?: number;
  theme: 'light' | 'dark';
  background?: string;
  seed?: string;
  variant?: string;
  /** Its colour label (core/labels.ts): how the Studio tells it apart from other compositions. Default blue. */
  label?: Label;
  /** Its icon in the Studio (core/labels.ts COMPOSITION_ICONS). Default layers. */
  icon?: CompositionIcon;
  /** Set on a copy taken from another project (ops/exchange.ts). */
  from?: Origin;
  /**
   * Rules the whole composition opts out of, each with the reason a reviewer reads (as a layer's `allow`). film: it is
   * not a film but a sheet to look at, such as a storyboard of shots looping side by side, so the rules that judge a
   * film's cut, pacing and reading at 1080p are left out (core/lint.ts FILM_ONLY); errors in what it draws stay.
   */
  allow?: { film?: string };
  /**
   * The sound track, as the render mixes it: every audio element, placed on the composition's clock. Set when the
   * composition is compiled, never written (a document that still has it is read with it turned into audio elements).
   */
  sounds?: Sound[];
  /** Stylesheets of @font-face rules the stage loads (the kept sites' fonts, /sites/<name>/fonts.css); set by the project, not written. */
  fonts?: string[];
};
/**
 * A sound clip on the video's timeline, as compiled from an audio element: src under media/ (or a linked absolute path), at = video seconds it starts,
 * in = seconds into the file, dur = how long it plays (default: to its end), volume (1 = as recorded), fadeIn and
 * fadeOut in seconds. A video element's own sound is here too (`video`), for as long as the element shows.
 */
export type Sound = {
  src: string;
  /** The audio element it was compiled from, or the video element whose own sound it is. */
  id?: string;
  /** The own sound of a video element (id), not an audio element: the timeline draws it with the video, not as a track. */
  video?: true;
  at?: number;
  in?: number;
  dur?: number;
  volume?: number;
  fadeIn?: number;
  fadeOut?: number;
  /** A keyframed volume, in place of volume: [seconds from its start, level] points, joined by straight lines. */
  gain?: [number, number][];
  /** At another speed: [seconds from its start, its file's second] points joined by straight lines, in place of
   * `in + t` (engine/src/mix.rs `Sound::source`; docs/decisions/media.md#speed). */
  map?: [number, number][];
  /** At another speed, whether its pitch moves with it; kept when not said (engine/src/mix.rs `Pitch`). */
  pitch?: 'keep' | 'shift';
};
/** What a composition does to its sounds' mix as a whole (engine/format sounds.rs `Master`,
 * docs/decisions/media.md#loudness): `gain` dB, then a limiter holding the true peak under `truePeak` dBTP; `loudness`
 * is the LUFS normalize_loudness brought it to, kept to tell when the mix has moved since. */
export type SoundMaster = { loudness?: number; gain?: number; truePeak?: number };
/** A mix's loudness (engine/src/loudness.rs `Measure`): LUFS, LU and dBTP; null where a silent mix has none. */
export type Loudness = {
  integrated: number | null;
  range: number;
  truePeak: number | null;
  maxMomentary: number | null;
  maxShortTerm: number | null;
  silent: boolean;
};
/** A sound's level t seconds from its start, along its gain points (or its volume). */
export function gainAt(s: Pick<Sound, 'gain' | 'volume'>, t: number): number {
  const g = s.gain;
  if (!g?.length) return s.volume ?? 1;
  if (t <= g[0]![0]) return g[0]![1];
  for (let k = 1; k < g.length; k++) {
    const [b, vb] = g[k]!,
      [a, va] = g[k - 1]!;
    if (t <= b) return b > a ? va + ((vb - va) * (t - a)) / (b - a) : vb;
  }
  return g.at(-1)![1];
}
export type Doc = {
  version?: number;
  meta?: Partial<Meta>;
  /** "tracks": its elements sit on numbered tracks at absolute times, as in Premiere or Resolve (core/tracks.ts);
   * without it, a layer composition: its elements draw in order, as in After Effects. */
  timeline?: 'tracks';
  /** A track composition's tracks: video bottom up, then audio. */
  tracks?: Track[];
  /** A layer composition's group layers (Layer.layer_group): timeline rows that hold adjacent layers. */
  layer_groups?: GroupLayer[];
  /** Its elements play one after another (Layer.sequence). */
  sequence?: boolean;
  /** The composition's camera: moves everything not fixed, groups included. */
  camera?: Camera;
  /** What it shows, drawn in order (the last on top): elements, and groups of elements. */
  elements?: Layer[];
  /** Where comments used to live: read once into the library (ops/project.ts) and gone from the file after. */
  notes?: Note[];
  assets?: Record<string, Asset>;
  motion?: Record<string, MotionPreset>;
  /**
   * Compositions nested in this one (composition layers, at any depth), by name, as the stage loads them. Filled in
   * when the document is handed to the stage (Project.stageDoc); never written to a file.
   */
  precomps?: Record<string, Doc>;
  /**
   * The project's own components this document uses (components/<tag>/, ops/components.ts), by tag: their code and
   * prop types, so the stage draws them wherever it runs. Filled in when the document is handed to the stage; never
   * written to a file.
   */
  components?: Record<string, StageComponent>;
};

/** A version 1 document: scenes, which migrate() (core/migrate.ts) turns into elements and groups. */
export type DocV1 = Doc & { scenes?: Scene[] };

/** A project component as the stage loads it: the module's code, a version of it, and each prop's type and default. */
export type StageComponent = {
  code: string;
  v: string;
  props: Record<string, { type: string; default?: unknown }>;
};

/** The DTCG types a project can write and carry in a package. */
export const TOKEN_TYPES = ['color', 'dimension', 'number', 'fontFamily', 'duration', 'spring', 'cubicBezier', 'curve', 'transition'] as const;
export type TokenType = (typeof TOKEN_TYPES)[number];

export type Token = { type?: string; value: any; dark?: any };
export type Tokens = Record<string, Token>;
export type TokenTree = { [k: string]: unknown };

/** A segment carries the preset it came from, so the rules can audit it by role; hand-keyed segments have none. */
export type CompiledSegment = Segment & {
  at: number;
  preset?: string;
  role?: MotionRole;
};
export type CompiledTransition = { type: TransitionType; dur?: number };
export type CompiledLayer = Omit<Layer, 'props' | 'anim' | 'typing' | 'path' | 'start' | 'end' | 'elements' | 'camera' | 'transition'> & {
  type: LayerType;
  path?: { at: number; x: number; y: number }[];
  props: Props;
  anim: CompiledSegment[];
  description?: string;
  typing?: { at: number; cps: number };
  /** The group it is in ("" for the composition itself). */
  group: string;
  /** Its window in the composition's time (absolute), on whole frames. It shows from start; past end it is gone, unless it ends with its group (then it plays on under a transition out). */
  start: number;
  end: number;
  startFrame: number;
  endFrame: number;
};
/**
 * The composition itself (id "") or one of its groups, with the elements it holds directly. Groups are listed parent
 * first, in document order; `children` gives the order elements and groups are drawn in (the last on top).
 */
export type CompiledGroup = {
  id: string;
  /** Its place in Compiled.groups. */
  index: number;
  parent: string | null;
  start: number;
  end: number;
  startFrame: number;
  endFrame: number;
  transition?: CompiledTransition;
  background?: string;
  /** Its camera as a layer with id "@camera" (type rect, never painted); absent when it has none. */
  camera?: CompiledLayer;
  /** The flat composition's placement in its parent, when authored. */
  transform?: CompiledLayer;
  /** Its elements share the space of the group it is in (Layer.space). */
  shared?: boolean;
  layers: CompiledLayer[];
  children: { group?: string; layer?: string }[];
};
export type OffFrame = {
  group?: string;
  layer?: string;
  field: string;
  value: Time;
  frame: number;
  off: number;
};
export type UnknownMotion = { layer: string; use: string };
export type Compiled = {
  /** The transition compositor's drawing tree when adjacent composition instances overlap at a cut. */
  presentation?: Compiled;
  doc: Doc;
  tokens: Tokens;
  /** The composition (groups[0], id "") and its groups. */
  groups: CompiledGroup[];
  /** Audio elements for editing their volume tracks, not painted layers. */
  audioLayers?: CompiledLayer[];
  meta: Meta;
  frames: number;
  offFrame: OffFrame[];
  unknownMotion: UnknownMotion[];
  /** The nested compositions (doc.precomps) compiled, by name; one map shared at every depth. */
  nested?: Record<string, Compiled>;
};

export type Range = {
  fromFrame: number;
  toFrame: number;
  from: number;
  to: number;
  frames: number;
};
export type Live = {
  group: CompiledGroup;
  lt: number;
  pin: number;
  inType: TransitionType | null;
  pout: number;
  outType: TransitionType | null;
};
export type EaseSpec =
  | { kind: 'spring'; k: number; z: number; settle: number }
  | { kind: 'linear'; d: number; settle: number }
  | {
      kind: 'bezier';
      p: [number, number, number, number];
      d: number;
      settle: number;
    }
  | { kind: 'curve'; name: string; d: number; settle: number };

/** A lint finding: rule id, severity, where, and a fix an agent can act on. */
/** error: fix before handoff. warn: fix, or leave a note saying why. review: a departure to confirm, not a defect. */
export type Severity = 'error' | 'warn' | 'review';
export type Issue = {
  rule: string;
  severity: Severity;
  message: string;
  fix: string;
  layer?: string;
  t?: number;
  [k: string]: unknown;
};

/** JSON Schema of a component's props (components/<tag>/schema.json). */
export type PropSchema = {
  type: 'number' | 'string' | 'boolean' | 'array';
  /** The name a person sees for it in the Studio's params (镜头角度), in the project's language; the prop's name if unset. */
  title?: string;
  description?: string;
  default?: unknown;
  enum?: string[];
  minimum?: number;
  maximum?: number;
  /** A number's step in the Studio's params (0.1, 5). */
  multipleOf?: number;
  /** A number's unit, shown after it (°, px, s, %). */
  'x-moga-unit'?: string;
  /** The visible part of the picture it changes (标题, 注释), in the project's language: the Studio's params list it
   * under that part. Params without one form one group. */
  'x-moga-group'?: string;
  'x-m3e-animatable'?: boolean;
  'x-m3e-token'?: string;
  'x-m3e-text'?: boolean;
  /** Element schema of an array prop (a list of labels marks its items x-m3e-text). */
  items?: {
    type: string;
    'x-m3e-text'?: boolean;
    'x-m3e-animatable'?: boolean;
  };
};
export type ComponentSchema = {
  $id: string;
  title: string;
  description: string;
  properties: Record<string, PropSchema>;
  /** project: one of the project's own (components/<tag>/). */
  'x-moga-source'?: 'project';
  /** How it is shown on its own (look, the Hub's live preview, its cover), in a 1920×1080 frame. */
  'x-moga-preview'?: PreviewHint;
  /** Its colour label (core/labels.ts LABELS): how the library and the Hub's chips colour it. Default teal. */
  'x-moga-label'?: Label;
  /** Its icon (core/labels.ts COMPONENT_ICONS). Default the component mark. */
  'x-moga-icon'?: string;
};
/**
 * A component's preview, as its publisher shows it: its box (w, h; centred, or at x, y), the props it is shown with,
 * keyframes from the element's start, and how long it runs. under "cut" puts two shots beneath it that cut at its
 * middle, for a transition or a blur; "shot" one shot, for a pointer, a callout or anything else drawn over a picture. Unset, it covers the whole frame with its
 * defaults on its own clock for 2 seconds (3 on the Hub).
 */
export type PreviewHint = {
  w?: number;
  h?: number;
  x?: number;
  y?: number;
  attrs?: Record<string, unknown>;
  anim?: unknown[];
  dur?: number;
  under?: 'cut' | 'shot';
};
export type Components = Record<string, ComponentSchema>;

/** A person's Test Mode billing state on MOGA Hub (hub/billing.ts). */
export type HubBilling = {
  /** live: what the person pays for (hub/billing-live.ts); test: Waffo Test Mode, kept apart */
  mode: 'live' | 'test';
  status: 'active' | 'canceling' | 'past_due' | 'canceled';
  plan: 'plus' | 'pro' | 'studio';
  interval: 'monthly' | 'yearly';
  period_end: string | null;
  canceled_at: string | null;
};
/** What a person pays for on MOGA Hub now (hub/plans.ts): plus while the trial lasts (trial: when it ends). */
export type HubPlan = {
  plan: 'free' | 'plus' | 'pro' | 'studio';
  trial: string | null;
  until: string | null;
  quota: number;
  devices: number;
  /** how many cloud projects their own space may keep (Free: 3); null: no limit */
  projects?: number | null;
  billing?: HubBilling;
  /** the Hub has opened sales to this person and nothing renews: they may subscribe (hub_checkout) */
  checkout?: true;
  test_checkout?: true;
};
