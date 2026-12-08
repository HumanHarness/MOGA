// Model-checks formal/create/Create.tla with TLC, once per config, and compares each result with what the config is
// expected to give (EXPECT below); formal/tlc.mjs runs it. docs/decisions/sync.md#create is the design.
import path from 'node:path';
import { check } from '../tlc.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);

const EXPECT = {
  // the design: listed only by its first save, and a day after making a record no save came for keeps its room's
  // documents as its first save, or is let go; a maker stopped anywhere, slow, back or gone, every project the list
  // shows opens, nothing an agent wrote is let go, and in the end no record is kept without a save
  Create: 'pass',
  // what MOGA did before: listed when made, so a maker stopped before its save leaves a project the list shows and
  // MOGA cannot open ("this cloud project has no snapshot yet")
  Today: 'ListedOpens violated',
  // opening from the room when there is no save covers the MCP server's projects, not the app's (made, then stopped
  // before its save: no save and nothing in its room)
  FromRoomOnly: 'ListedOpens violated',
  // listed only once saved, but a maker that never comes back leaves a record kept forever
  NoSweep: 'temporal violated',
  // settled by letting every unsaved record go: an agent's project whose save was refused loses what it wrote
  NoKeep: 'KeepsWork violated',
};

check(here, 'Create', EXPECT);
