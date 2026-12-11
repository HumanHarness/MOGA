// Model-checks formal/delete/Delete.tla with TLC, once per config, and compares each result with what the config is
// expected to give (EXPECT below); formal/tlc.mjs runs it. docs/decisions/sync.md#delete is the design.
import path from 'node:path';
import { check } from '../tlc.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);

const EXPECT = {
  // the design: the room's record says deleting first, the room purged in its turn keeping its record, a deleted
  // project's room refused; and a deletion begun ends with the row gone, the room empty, nothing linked and every copy a
  // project of its own computer
  Delete: 'pass',
  // the code before: the space let go first, the room never told, a deleted project's room open to whoever came next
  Before: 'NoLeak or NoTakeover or RoomEmpty violated',
  // without the room's record saying deleting, a copy joins again after the purge: it links a file after the unlink, or
  // is still in the room when the row goes
  NoTombstone: 'NoLeak or NoTakeover violated',
  // a room emptied of its record too: a save that read the project live before the deletion writes it live again, and
  // a copy joins a project whose row is gone
  NoTomb: 'NoTakeover or StaysGone or RoomEmpty or NoLeak violated',
  // a message that read the project before the purge links its file after the unlink
  NoSerial: 'NoLeak violated',
  // a hello to a deleted project's room takes it over (and fills its storage again)
  NoFence: 'NoTakeover or RoomEmpty violated',
  // the room never told keeps its copies connected and the project in its storage after the row is gone
  NoPurge: 'NoTakeover or RoomEmpty violated',
};

check(here, 'Delete', EXPECT);
