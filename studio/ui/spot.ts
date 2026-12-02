// Where the Studio's controls are, by their testID, so the guide can point at one and work it: the same press, the same
// typing, the same drag a person's hand makes, so what follows on screen is the real thing. Buttons, fields and menus
// register themselves; a view that is not one of those (the stage, a timeline lane) takes `ref={spot('…', …)}`.
import { cleanup, type ViewRef } from 'nsh';
import { perScope } from '../scope';

/** A pointer event as the guide makes it: where it is in the view that took it and in the window. */
export type Point = { locationX: number; locationY: number; pageX: number; pageY: number; modifiers: { shift: boolean; platform: boolean } };
/** A view's own drag handlers (its responder's grant, move and release), so the guide's drag runs the same code. */
export type Drag = { grant: (e: Point) => void; move: (e: Point) => void; release: (e: Point) => void };

/** Keys held through a press (Shift adds a row to what is picked). */
export type Keys = { shift?: boolean };
export type Spot = {
  ref: ViewRef;
  press?: (keys?: Keys) => void;
  /** A field: what it holds, and the text to put in it. */
  value?: () => string;
  type?: (text: string) => void;
  /** An editor that takes keys where its caret is (chips and an @ list follow the typing): one character more. */
  key?: (ch: string) => void;
  /** A menu: picks one of its items by value. */
  choose?: (value: string) => void;
  drag?: Drag;
  /** A place files can be let go over: brings this file in as a dropped one would. */
  drop?: (name: string, bytes: Uint8Array) => void;
};
/** A window's controls by testID. */
export const spots = perScope(() => new Map<string, Spot>());

type Acts = Omit<Spot, 'ref' | 'press'>;

/** A ref that files the view under `id` while it is mounted; `press` reads the control's current action. */
export function spot(id: string | undefined, press?: () => ((keys?: Keys) => void) | undefined, acts: Acts = {}) {
  if (!id) return undefined;
  let mine: Spot | undefined;
  const all = spots();
  cleanup(() => {
    if (mine && all.get(id) === mine) all.delete(id);
  });
  return (ref: ViewRef) => {
    mine = { ref, press: press && ((keys) => press()?.(keys)), ...acts };
    all.set(id, mine);
  };
}
