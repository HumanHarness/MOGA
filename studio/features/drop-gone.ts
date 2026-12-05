// Deleted items leave the preview: their tabs close and their pins go (tabs-gone.ts says which).
import { op, type Info } from '../api';
import { here } from '../scope';
import { closeTabsWhere, info, tabs } from '../store';
import { pins, unpin } from './pins';
import { missing, showsAny, type Gone } from './tabs-gone';

/** Closes the tabs that show what `gone` names, and takes off its pins. */
export function dropGone(gone: Gone[]) {
  if (!gone.length) return;
  closeTabsWhere((t) => showsAny(t, gone));
  for (const p of pins()) if (showsAny(p, gone)) unpin(p);
}

/** Asks the project what it still has and drops the tabs and pins of compositions and assets it no longer lists (one
 * an agent deleted). */
export async function dropMissing() {
  const open = [...tabs(), ...pins()];
  if (!open.some((t) => t.kind === 'composition' || t.kind === 'asset' || (t.kind === 'doc' && t.name.startsWith('layer:')))) return;
  const s = here();
  const i = await op<Info>('info', {}, s).catch(() => null);
  if (!i) return;
  s.run(() => {
    info.set(i);
    dropGone(missing([...tabs(), ...pins()], i));
  });
}
