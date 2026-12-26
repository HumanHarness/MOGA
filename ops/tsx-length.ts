// How long a project's compositions are, as a placed one's clip on the timeline reads it (core/tsx-source.ts).
import fs from 'node:fs';
import path from 'node:path';
import type { LengthOf } from '../core/tsx-source.ts';
import { numberOf } from '../core/tsx-time.ts';
import { parseTsx } from './tsx-parse.ts';

/** Reads each composition's length once: undefined for one that is missing, does not parse or writes it another way.
 * `text`: a file's text by its project path, for the lengths a version had; none: as the files are now. */
export function compositionLength(dir: string, text = (file: string) => fs.readFileSync(path.join(dir, file), 'utf8')): LengthOf {
  const read = new Map<string, number | undefined>();
  return (file) => {
    if (!read.has(file)) {
      let length: number | null | undefined;
      try {
        const root = parseTsx(text(file)).root[0];
        length = root && numberOf(root, 'duration');
      } catch {
        // a file that cannot be read is the compiler's to report; its clip is drawn and trimmed without a length
      }
      read.set(file, length ?? undefined);
    }
    return read.get(file);
  };
}
