// Operations recorded in history that undo does not take back as a step (ops/history.ts replay).

/** MOGA's own migrations of a project's files (JSON to TSX, inline compositions to files): a floor for undo, as the
 * project's start is. Undoing one put the old format back, which the Studio migrated again, and a few quick undos took
 * the project back to JSON (#1804). */
export const MIGRATIONS = new Set(['convert_project', 'separate_compositions']);

/** What moves or replaces a file and rewrites the films that name it: no change of the films to take back, as their names
 * follow the table, which undo leaves as it is. */
export const MOVES = new Set(['move_media', 'relink_media', 'relink_reference']);
