// The project the hands' monkey (scripts/ui-fuzz.ts --hands) works on: two compositions written in TSX, small enough to
// draw at once and with one of everything a hand takes on the frame and the timeline: a card with keyframes, a text, a
// shape in depth under a camera with a move of its own, and a second composition with elements of the same ids (a press
// that lands in the wrong composition shows as a change there).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** The layers of one composition: `turn` moves them, so the two are not alike. */
const layers = (turn: number) => `    <Camera id="cam" x={480} y={270} lens={1000} />
    <Rect id="card" x={[{ at: 0, value: ${300 + turn} }, { at: 1, value: ${420 + turn} }, { at: 2, value: ${360 + turn} }]} y={250} w={260} h={150} fill="#f0c020" />
    <Rect id="far" threeD x={700} y={${330 - turn / 4}} z={200} w={180} h={120} fill="#20a070" />
    <Text id="title" x={640} y={90} size={54} text="Hands ${turn}" color="#1420cf" />`;

/** One composition's source. */
export const source = (id: string, turn: number) => `export default (
  <Composition id="${id}" width={960} height={540} fps={30} duration={4} background="#edf0f5">
${layers(turn)}
  </Composition>
);
`;

/** A fresh project in a temp folder: its path. */
export function handsProject(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-ui-hands-'));
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'Hands' }));
  fs.writeFileSync(path.join(dir, 'compositions/main.tsx'), source('main', 0));
  fs.writeFileSync(path.join(dir, 'compositions/second.tsx'), source('second', 80));
  return dir;
}
