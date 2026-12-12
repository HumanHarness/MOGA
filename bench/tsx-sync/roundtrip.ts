// The invariant structure-first sync rests on: printing a file's structure and reading it again gives the same
// structure, for every file. Usage: node roundtrip.ts <file.tsx>…
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { model, toJson, print, fmt } from './codec.ts';

let ok = 0;
const bad: string[] = [];
for (const f of process.argv.slice(2)) {
  const text = await fmt(readFileSync(f, 'utf8'));
  if (model(text).errors || !model(text).order.length) continue; // not a composition or component body
  const j = toJson(text);
  try {
    const again = toJson(await print(j));
    if (isDeepStrictEqual(j, again)) ok++;
    else bad.push(f);
  } catch (e) {
    bad.push(`${f} (${String(e).split('\n')[0].slice(0, 80)})`);
  }
}
console.log(`round trip: ${ok} files the same${bad.length ? `, differ: ${bad.join(', ')}` : ''}`);
