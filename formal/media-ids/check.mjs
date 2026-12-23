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
  ],
);
