// A following camera's spring dragged in its 跟随 row (camera-follow.tsx): the `follow` adapter of held-value.ts. While
// a number is held the stage draws the camera with that spring (tuned, not written: the host sets `followSpring` in the
// source it draws, ops/engine-preview.ts), and the row shows it; letting go writes one move_camera { follow } and the
// stage keeps drawing it until it has loaded the write. Design: docs/decisions/camera.md §4c.
import type { Spring } from '../../core/camera-follow.ts';
import { op } from '../api';
import { here } from '../scope';
import { refresh, tell } from '../store';
import { errorWords } from './error-words';
import type { Adapter } from './held-value';
import { held } from './held-param';
import { tune, untune } from './preview-stage';

export type FollowHold = {
  composition: string;
  camera: string;
  on: string;
  at: number;
  /** The spring written now. */
  spring: () => Spring;
  /** The row's draft: the spring shown while held, null when it shows the document's. */
  show: (s: Spring | null) => void;
};

const keyOf = (d: FollowHold) => 'camera-follow:' + d.camera;

function followHeld(d: FollowHold): Adapter {
  const w = here();
  return {
    key: keyOf(d),
    frame: 'tuned',
    doc: () => d.spring(),
    draw: (v) => {
      const s = v as Spring;
      d.show(s);
      tune(d.camera, 'followSpring', { bounce: s.bounce, duration: s.duration });
    },
    write: (v) => {
      const s = v as Spring;
      return op('move_camera', { composition: d.composition, camera: d.camera, at: d.at, follow: { on: d.on, ...s } }, w).then(
        () => (void w.run(refresh), true),
        (e: unknown) => (w.run(() => tell(errorWords(e))), false),
      );
    },
    settle: (written) => untune(written),
    drop: () => d.show(null),
    undraw: () => {
      d.show(null);
      void untune();
    },
  };
}

/** The spring dragged to s: drawn, nothing written. */
export const holdFollow = (d: FollowHold, s: Spring) => held().hold(followHeld(d), s);
/** Let go: written once (nothing when it is the spring written). */
export const dropFollow = (d: FollowHold) => held().commit(keyOf(d));
