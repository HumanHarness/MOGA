// Model-checks formal/media-ids/MediaIds.tla with TLC (formal/tlc.mjs): media ids made on two devices before either
// hears of the other's (ops/media-ids.ts idOf), merged per property by live sync.
import { fileURLToPath } from 'node:url';
import { check } from '../tlc.mjs';

check(
  fileURLToPath(new URL('.', import.meta.url)),
  'MediaIds',
  {
    MediaIds: 'pass',
    // ids from the stem alone: two devices' cat.png both get "cat", the room keeps one, a note names the other's file
    Before: 'ChipKeepsFile violated',
  },
  [
    {
      module: 'SamePath', // two devices' new files at one path (core/sync-beside.ts)
      expect: {
        SamePath: 'pass',
        RoomOver: 'Lost violated', // the room puts the second file over the first
        CopyOver: 'Lost violated', // a copy puts what it hears over its own file, whose bytes are nowhere else yet
        BytesOnly: 'Kept violated', // only the bytes say they are new: the entry, which goes first, takes the other's path and folder
      },
    },
    {
      module: 'TwoMoves', // one file moved by two devices at once (core/sync-beside.ts placed)
      expect: {
        TwoMoves: 'pass',
        MoveLeft: 'Once violated', // the earlier move's file stays, named by no id
        NotWhose: 'Named violated', // a move or a deletion removes the old path, which another id names by now
        SaidNothing: 'Named violated', // the same bytes back at the old path are no change, and another's move removes them
      },
    },
    {
      module: 'Filing', // a file filed or tagged while another device moves it (ops/organize.ts)
      expect: {
        Filing: 'pass',
        FiledByPath: 'Kept violated', // the folder stays with the old path
      },
    },
    {
      module: 'Replaced', // a file replaced or moved while another device moved it and put another in its place
      expect: {
        Replaced: 'pass',
        NoOf: 'Both violated', // the move's removal takes the other file, now at the old path
        NoId: 'Both violated', // the replacement goes over the other file
        OldBytes: 'Both violated', // the move brings the old bytes along, and what replaced them is named by no id
        RoomOnly: 'Both violated', // a copy measures its change again on what it hears, and says the wrong thing then
      },
    },
    {
      module: 'Names', // elements naming files by path while two devices move them (core/sync-names.ts)
      expect: {
        Names: 'pass',
        NamesPathOnly: 'Shows violated', // a change says a path alone: by the time it lands another file, or none, is there
        NamesStay: 'Shows violated', // what the project said already keeps the old path when a move lands
        NamesRoomOnly: 'Shows violated', // a copy shows what it hears by the old path beside its own move, and its next change takes that for its own
        NamesText: 'Shows violated', // an element given another file at the path it named is no change by its text
      },
    },
  ],
);
