// The video files renders in this process are writing now, each with the job writing it (none: a render the caller
// waits for) and the call that asked for it: a second render of the same file is refused, or handed the job already
// on it, since two encoders writing one file spoil it and each other. Desktop and web version alike.

export type Writer = { job?: string; key: string };
const writing = new Map<string, Writer>();
/** A render in this process has claimed its output, even when its caller waits for it directly. */
export const rendering = () => writing.size > 0;

/** Who is writing out (an absolute path), if anyone. */
export const writerOf = (out: string): Writer | undefined => writing.get(out);

/** Marks outs (absolute paths) as being written; the function returned unmarks them. */
export function claimOutputs(outs: string[], key: string, job?: string): () => void {
  const entry: Writer = { job, key };
  for (const o of outs) writing.set(o, entry);
  return () => {
    for (const o of outs) if (writing.get(o) === entry) writing.delete(o);
  };
}
