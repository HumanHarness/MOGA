// Model-checks formal/tsx/Tsx.tla (a composition in TSX under live sync: a file that does not parse, held and put back
// on top; elements added under one id on several copies) with TLC, once per config, and compares each result with what
// the config is expected to give; formal/tlc.mjs runs it. docs/decisions/tsx-format.md#recommend.
import { check } from '../tlc.mjs';

const here = import.meta.dirname;

const EXPECT = {
  // the code: a file that does not parse is held, put back on top of the tree once it parses, and an element added
  // where its id is taken goes in beside the other: every rule holds
  Tsx: 'pass',
  // sync writes the room's tree over a file that does not parse: the person's typing is lost
  NoHold: 'NoLostEdit violated',
  // a file that parses again is taken as it is, not put on top: what the room changed while it was held is undone
  NoRebase: 'Meant violated',
  // an element added where its id is taken goes over the other (sync-patch before `add`): the copy whose element was
  // written over puts it back over the other's, and the two copies fight over the id
  Overwrite: 'Meant violated',
  // an element this copy added went in under another id, and the copy goes on measuring its edits by the old id: its
  // edit to the element it added after adding it is lost
  NoMove: 'NoLostEdit violated',
  // a change says nothing of which element it was made to, only its id: an element removed and made again under its id
  // is removed again by a copy that removed the old one and had not yet heard so
  NoBorn: 'NoLostAdd violated',
  // three adds: a copy adds a second element before it hears that its first went in under another id, the one it gives
  // the second; every rule holds
  AddAgain: 'pass',
  // the element at an id a moved one takes goes, whether the room had it or it was added here since (#3046)
  AddLost: 'NoLostAdd violated',
};

check(here, 'Tsx', EXPECT, [
  {
    module: 'Refactor',
    expect: {
      Refactor: 'pass',
      MoveRestart: 'Kept violated', // Restart discards the pending edit over a peer's change.
      MoveOccupied: 'Kept violated', // Reusing the old id prevents following a move.
      MoveStale: 'Kept violated', // A refactor copies stale attributes over a peer's edit.
      MoveMissing: 'Kept violated', // A peer's later edit still addresses the old path.
      MoveGuessed: 'Distinct violated', // Treating a replacement as a move edits the wrong element.
      MoveReused: 'Distinct violated', // An old edit is applied to the next occupant of the id.
    },
  },
  {
    module: 'Removal',
    expect: {
      Removal: 'pass',
      RemovalBefore: 'NoSilentLoss violated', // A removal does nothing where the element was, and nothing says so (#2647).
      RemovalSilent: 'NoSilentLoss violated', // Relocations are followed; an element put in a new group stays unsaid.
    },
  },
]);
