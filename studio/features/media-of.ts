// The project's files as a message or a note names them: media:<id> since files added in a message or a note are named by
// their id (it holds when the file is renamed or filed elsewhere), media:<path> in what was written before.
import { media, references } from '../store';

/** A picture, a sound or subtitles under media/, by its id or its path. */
export const mediaOf = (x: string) => media().find((m) => m.id === x || m.path === x);

/** Where the file a mention names is now: its id as the file's current path, a path as it is. */
export const fileOf = (x: string) => mediaOf(x)?.path ?? references().find((r) => r.id === x)?.path ?? x;
