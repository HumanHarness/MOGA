// The transcripts a project holds (core/transcript.ts), as its operations read them.
import fs from 'node:fs';
import path from 'node:path';
import { parseTranscript, transcriptPath, type Transcript } from '../core/transcript.ts';
import { MEDIA_ID, pathOf } from './media-ids.ts';

/** A media file's transcript, or null when there is none yet. */
export function readTranscript(dir: string, id: string): Transcript | null {
  const f = path.join(dir, transcriptPath(id));
  return fs.existsSync(f) ? parseTranscript(JSON.parse(fs.readFileSync(f, 'utf8'))) : null;
}

/** The media files something is written down for, by path. The library marks them without reading what it says. */
export function transcribedPaths(dir: string): Set<string> {
  const at = path.join(dir, path.dirname(transcriptPath('x')));
  const ids = fs.existsSync(at) ? fs.readdirSync(at).map((f) => path.basename(f, '.json')) : [];
  return new Set(ids.filter((id) => MEDIA_ID.test(id)).flatMap((id) => pathOf(dir, id) ?? []));
}
