// What just changed (docs/decisions/studio.md#presence): a version that lands from an agent (a chat's, Claude Code or
// Codex through moga mcp, a moga command) or from another device through live sync shows on the frame for a moment:
// the elements it changed on the composition in front, outlined in its author's colour, with a tab that says who and
// what (Claude Code · 标题改粗). It fades as store.ts's `landed` keeps it (LANDED_MS). A person's own change in this
// Studio shows nothing: they saw it as they made it.
import { clientName } from '../../core/clients.ts';
import { op, type Commit } from '../api';
import { composition } from '../store';
import { landed } from '../landed';
import { here, perScope, scoped } from '../scope';
import { presence } from './presence';

/** The elements each version changed, by its id, once asked ('changes' between it and its parent): layers by
 * composition. */
const layersBy = scoped<Record<string, { composition?: string; layer?: string }[]>>({});
const asked = perScope(() => new Set<string>());

function unitsOf(c: Commit) {
  const got = layersBy()[c.id];
  if (got || !c.parent || asked().has(c.id)) return got ?? [];
  asked().add(c.id);
  const w = here();
  void op<{ units: { kind: string; composition?: string; layer?: string }[] }>('changes', { from: c.parent, to: c.id })
    .then((x) => x.units.filter((u) => u.kind === 'layer' && u.layer))
    .catch(() => [])
    .then((units) => w.run(() => layersBy.set({ ...layersBy(), [c.id]: units })));
  return [];
}

/** Whose a version is, as presence names them: the participant's id (its colour) and name. Null for a person's own
 * change in a Studio on this device. */
export function authorOf(c: Commit): { id: string; name: string } | null {
  const a = c.author;
  const id = a.by
    ? `chat-${a.by.chat}`
    : a.surface === 'mcp' && a.session
      ? `mcp-${a.session}`
      : c.synced && c.device
        ? `device-${c.device.id}`
        : a.kind === 'agent'
          ? `agent-${a.client ?? a.surface ?? ''}`
          : null;
  if (!id) return null;
  const named = presence().find((p) => p.id === id)?.name;
  return { id, name: named ?? (c.synced && c.device ? c.device.name : a.client ? clientName(a.client) : a.surface === 'cli' ? 'moga' : 'Agent') };
}

/** What landed on the composition in front, each with whose it is, the elements it changed there, and its words. */
export type Landed = { id: string; name: string; layers: string[]; message: string; commit: string };
export function landedHere(): Landed[] {
  const comp = composition();
  if (!comp) return [];
  return landed().flatMap((c) => {
    const who = authorOf(c);
    if (!who) return [];
    const layers = [...new Set(unitsOf(c).flatMap((u) => (u.composition === comp && u.layer ? [u.layer] : [])))];
    return layers.length ? [{ ...who, layers, message: c.message.split('\n')[0]!.trim(), commit: c.id }] : [];
  });
}

/** The elements that just changed, for the stage to follow (preview-stage.ts followList): their boxes come back with
 * the rest. */
export const landedPicks = () => [...new Set(landedHere().flatMap((l) => l.layers))].map((layer) => ({ scene: '', layer }));
