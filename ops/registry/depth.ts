// Depth space (FR1): a camera with a lens draws every element in perspective at its z, and nested compositions can
// share that space (core/depth.ts). Part of the operation registry (DP6): ops/registry/compositions.ts lists these.
import type { Operation } from '../operation.ts';
import type { Camera, Doc, Layer, Segment } from '../../core/types.ts';
import * as MG from '../../core/core.ts';
import { S } from './inputs.ts';
import { elementOf, mutateComposition } from './editing.ts';

/** The camera a depth operation changes: the composition's, or a nested composition's (element). */
function cameraOf(d: Doc, element?: string): Camera {
  if (!element) return (d.camera ??= {});
  const g = elementOf(d, element);
  if (!MG.isGroup(g)) throw new Error(`"${element}" is not a composition nested in this one: only a composition has a camera`);
  if (g.space === 'shared') throw new Error(`"${element}" shares the space it is in, and is seen through that camera: change that one`);
  return (g.camera ??= {});
}

const CAMERA_PROPS = ['x', 'y', 'zoom', 'z', 'lens', 'focus', 'aperture'];

export const DEPTH_OPERATIONS: Operation[] = [
  {
    name: 'set_depth',
    idempotent: true,
    fr: 'FR1',
    description:
      'Make a composition a depth space and lay out its camera: with a lens (px, e.g. 1200) every element is drawn in perspective at its z (px; 0 is life size with the camera at z 0, larger is nearer, as in CSS and three.js: z 600 comes toward the viewer, z −2400 is far behind): scale lens / (lens + camera z − z), nearer over farther (the element order only breaks ties), so lowering the camera\'s z pushes it into the space with parallax, and an element whose z is keyframed up (set_keyframe prop z) flies from the back to the front. aperture is the depth-of-field blur, px, of something infinitely far: things away from focus blur as a lens blurs them, and one rushing past the camera melts away. focus is a z or "@<element>" to follow that element (pull_focus moves it). lens 0 goes back to the flat camera. share lists nested compositions whose elements join this space (space "shared": one depth order and this camera, so an element outside them can pass between theirs; their own camera, ground and transition are not drawn); unshare makes them frames of their own again. Elements marked fixed stay on the frame.',
    mutates: true,
    input: {
      type: 'object',
      required: ['composition'],
      properties: {
        composition: S.composition,
        element: { type: 'string', description: "A nested composition whose own camera to set (default: the composition's)" },
        camera: {
          type: 'object',
          description: 'Camera props to set: lens, z, focus (a z or "@<element>"), aperture, x, y, zoom',
          properties: {
            lens: { type: 'number', minimum: 0 },
            z: { type: 'number' },
            focus: { type: ['number', 'string'] },
            aperture: { type: 'number', minimum: 0 },
            x: { type: 'number' },
            y: { type: 'number' },
            zoom: { type: 'number', exclusiveMinimum: 0 },
          },
          additionalProperties: false,
        },
        share: { type: 'array', items: { type: 'string' }, description: 'Nested compositions whose elements join this space' },
        unshare: { type: 'array', items: { type: 'string' }, description: 'Nested compositions to make frames of their own again' },
      },
    },
    run: (ctx, i) => {
      if (!i.camera && !i.share?.length && !i.unshare?.length) throw new Error('set_depth takes camera, share or unshare');
      const doc = mutateComposition(ctx, i.composition, (d) => {
        if (i.camera) {
          const cam = cameraOf(d, i.element);
          cam.props = { ...cam.props, ...i.camera };
        }
        for (const [ids, space] of [
          [i.share ?? [], 'shared'],
          [i.unshare ?? [], undefined],
        ] as const)
          for (const id of ids) {
            const g = elementOf(d, id);
            if (!MG.isGroup(g)) throw new Error(`"${id}" is not a composition nested inline in this one`);
            if (space) g.space = space;
            else delete g.space;
          }
      });
      const cam = i.element ? (MG.findElement(doc, i.element)?.el as Layer | undefined)?.camera : doc.camera;
      return { composition: i.composition, camera: Object.fromEntries(Object.entries(cam?.props ?? {}).filter(([k]) => CAMERA_PROPS.includes(k))) };
    },
  },
  {
    name: 'pull_focus',
    fr: 'FR1',
    description:
      "Pull focus in a depth space (set_depth): from `at`, over `dur` seconds, the camera's focus moves from wherever it is to an element (`to`: its id or name; from then on the focus follows that element as it moves in z) or to a z (a number). The rest goes soft by the camera's aperture. A pull is a keyframe on the camera's focus: get_composition shows it under camera.anim.",
    mutates: true,
    input: {
      type: 'object',
      required: ['composition', 'to', 'at'],
      properties: {
        composition: S.composition,
        element: { type: 'string', description: "A nested composition whose own camera pulls (default: the composition's)" },
        to: { type: ['string', 'number'], description: 'The element to focus on (id or name), or a z' },
        at: S.time,
        dur: { type: 'number', minimum: 0, description: 'Seconds the pull takes (default 1)' },
        ease: { description: 'Any ease a keyframe takes (default: a cubic ease in and out over dur)' },
      },
    },
    run: (ctx, i) => {
      const dur = i.dur ?? 1;
      mutateComposition(ctx, i.composition, (d) => {
        if (typeof i.to === 'string') elementOf(d, i.to);
        const cam = cameraOf(d, i.element);
        if (!Number(cam.props?.lens)) throw new Error("the camera has no lens: set_depth { camera: { lens: 1200 } } first, or focus is the flat camera's z");
        const seg: Segment = { prop: 'focus', at: i.at, dur, to: typeof i.to === 'string' ? `@${i.to}` : i.to, ease: i.ease ?? { curve: 'inOutCubic', dur } };
        cam.anim = [...(cam.anim ?? []), seg];
      });
      return { composition: i.composition, focus: typeof i.to === 'string' ? `@${i.to}` : i.to, at: i.at, dur };
    },
  },
];
