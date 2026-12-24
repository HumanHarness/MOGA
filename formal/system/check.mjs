// Model-checks formal/system/System.tla (a cloud project across its three layers: each device's copy, the room's
// Durable Object, R2 and the owner's space; docs/decisions/sync.md#layers) with TLC, once per config, and compares each
// result with what the config is expected to give (EXPECT below); formal/tlc.mjs runs it.
import path from 'node:path';
import { check } from '../tlc.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);

const EXPECT = {
  // the code: A saves its project to the cloud and joins, B opens it from the cloud and joins; they edit online and
  // offline, A adds a media file (reserved, uploaded, then named), the plan goes up and down, the sweep runs, the
  // project is deleted. Never more editors than the plan, nothing a reader sends lands, the room never names bytes R2
  // lacks, a deleted project leaves nothing, the first upload never loses the project, no edit is dropped before the
  // room had it, a first upload never lands over a project, and quiet copies agree
  System: 'pass',
  // a room that takes any first upload: two copies that both found the room empty, the second's over the first's
  // later edits (the code before the room refused a seed into a room with a project)
  DoubleSeed: 'SeedFirst violated',
  // the code before: a copy joining a room with no shadow took the room's project whole, dropping an edit made
  // between its save (or open) and the room's answer
  Before: 'NoLostEdit violated',
  // the change naming a media file sent before its chunks are in R2
  NoUploadFirst: 'NoDangling violated',
  // the sweep taking a reserved upload's chunks before the room names them
  NoSweepGuard: 'NoDangling violated',
  // a room that applies a reader's change (one sent before it heard it was demoted)
  NoReaderFilter: 'ReaderNoEffect violated',
  // a room that answers a reader's change as applied with nothing in it: its copy takes the edit off its disk, of a
  // first upload the whole project (#2631)
  ReaderEmptied: 'ProjectKept violated',
  // a room that reads the plan only at hello
  NoRecheck: 'WithinPlan violated',
  // a room that lets a copy back in after its project was deleted (an offline copy coming back fills it again)
  NoFence: 'DeletedEmpty violated',
  // a copy that takes an empty room's project (nothing) as its own
  EmptySeed: 'ProjectKept violated',
};

check(here, 'System', EXPECT);
