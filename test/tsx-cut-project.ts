// The track composition tsx-cut.test.ts and tsx-silence.test.ts cut (issue 1865): a video whose sound is separated onto
// a track that syncs (voice), a title on a track that does not, and music on a locked track.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { lanes, overlapIn } from '../core/tsx-tracks.ts';

export const SOURCE = `export default (
  <Composition id="film" timeline="tracks" width={640} height={360} fps={30} duration={12}>
    <Track id="main">
      <Video id="talk" src="media/talk.mp4" start={0} duration={6} offset={0} muted={true} />
      <Video id="b" src="media/talk.mp4" start={6} duration={2} offset={3} />
    </Track>
    <Track id="voice">
      <Audio id="say" src="media/talk.mp4" start={0} duration={6} offset={0} />
    </Track>
    <Track id="titles" sync={false}>
      <Text id="t1" text="Hello there" x={320} y={180} size={32} start={7} duration={1} />
    </Track>
    <Track id="music" locked={true} sync={false}>
      <Audio id="m" src="media/talk.mp4" start={0} duration={8} />
    </Track>
  </Composition>
);
`;

export function project() {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  const file = path.join(dir, 'compositions', 'film.tsx');
  fs.writeFileSync(file, SOURCE);
  const ctx = createContext(dir);
  const read = () => fs.readFileSync(file, 'utf8');
  const run = (name: string, i: Record<string, unknown>) => registry.run(name, { composition: 'film', ...i }, ctx) as Promise<Record<string, any>>;
  /** Each clip as [track, start, end] in seconds, and each track's clips in time order. */
  const where = () => {
    const t = parseTsx(read());
    assert.equal(overlapIn(t), null);
    return Object.fromEntries(lanes(t).flatMap((l) => l.clips.map((c) => [c.id, [l.id, c.from / 30, c.to / 30]] as const))) as Record<
      string,
      [string, number, number]
    >;
  };
  const order = (track: string) =>
    lanes(parseTsx(read()))
      .find((l) => l.id === track)!
      .clips.map((c) => c.id);
  const refused = async (i: Record<string, unknown>, why: RegExp) => {
    const before = read();
    await assert.rejects(run('cut', i), why);
    assert.equal(read(), before, 'the cut was refused, yet the file changed');
  };
  return { dir, ctx, read, run, where, order, refused };
}
