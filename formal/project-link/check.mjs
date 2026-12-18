// Model-checks formal/project-link/ProjectLink.tla with TLC, once per config, and compares each result with what the
// config is expected to give (EXPECT below); formal/tlc.mjs runs it. docs/decisions/sync.md#project-link is the design.
import path from 'node:path';
import { check } from '../tlc.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);

const EXPECT = {
  // the design: a failed turn-on deletes what it made, and deleting from here forgets what was agreed only once the Hub
  // deleted it; no edit is overwritten and no cloud project is left that nothing links to
  ProjectLink: 'pass',
  // a turn-on that made its cloud project and failed leaves it in the cloud for good
  NoCleanup: 'temporal violated (NoOrphan)',
  // the pending deletion let go after a try that never reached the Hub (an offline error naming a Hub at a 404 port read
  // as not-found, #1917): the cloud project stays for good, listed nowhere
  NoAnswer: 'Pending violated',
  // forgetting what was agreed as soon as deleting starts: the Hub refuses, the folder is live again, takes the room's
  // files whole, and an edit made meanwhile is gone
  NoKeep: 'NoLostEdit violated',
  // the code before: both (TLC stops at the first)
  Before: 'NoLostEdit violated, or temporal violated (NoOrphan)',
  // the web version before cloud_save joined the room: 新建工程 in the cloud saved the project, which then read as live,
  // and nothing ever joined its room (no keepLive tick in a tab), so the rail said offline and no edit reached the room
  Web: 'temporal violated (InRoom)',
  // the desktop app and `moga serve` without it: keepLive's tick joins the room a few seconds later
  Desktop: 'pass',
};

check(here, 'ProjectLink', EXPECT);
