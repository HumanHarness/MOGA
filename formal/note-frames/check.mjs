// Model-checks formal/note-frames/NoteFrames.tla with TLC (formal/tlc.mjs): the frames a note keeps
// (ops/registry/note-frames.ts) go with the note on every device (ops/note-frame-files.ts), and without removing them by
// name a note deleted on another device leaves its frames behind.
import { fileURLToPath } from 'node:url';
import { check } from '../tlc.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
check(here, 'NoteFrames', { NoteFrames: 'pass', FramesBefore: 'NoOrphanFrame violated' });
