// Who is on a project, as one device tells the others through its room (docs/decisions/studio.md#presence): what a
// participant says, and the check of a list a device sent (hub/room.ts passes it on, never keeps it).
/** One participant as a device tells the others (ops/presence.ts Participant, without its clocks). */
export type RoomPresence = {
  id: string;
  kind: 'person' | 'agent';
  name: string;
  client?: string;
  chat?: string;
  state: 'here' | 'looking' | 'editing' | 'away';
  where?: { composition?: string; elements?: string[]; t?: number };
};
/** How many participants one device tells of, at most. */
const PRESENCE_MAX = 50;
const str = (v: unknown, max: number) => typeof v === 'string' && v.length > 0 && v.length <= max;
/** A presence list as a device sent it, checked and cut to what a room passes on; null when it is not one. */
export function presenceList(v: unknown): RoomPresence[] | null {
  if (!Array.isArray(v) || v.length > PRESENCE_MAX) return null;
  const out: RoomPresence[] = [];
  for (const x of v as Record<string, unknown>[]) {
    if (!x || !str(x.id, 120) || !str(x.name, 80) || (x.kind !== 'person' && x.kind !== 'agent')) return null;
    if (!['here', 'looking', 'editing', 'away'].includes(x.state as string)) return null;
    const w = (x.where ?? {}) as Record<string, unknown>;
    const elements = Array.isArray(w.elements) ? w.elements.filter((e) => str(e, 200)).slice(0, 200) : undefined;
    const where = {
      ...(str(w.composition, 200) ? { composition: w.composition as string } : {}),
      ...(elements?.length ? { elements: elements as string[] } : {}),
      ...(typeof w.t === 'number' && Number.isFinite(w.t) && w.t >= 0 ? { t: w.t } : {}),
    };
    out.push({
      id: x.id as string,
      kind: x.kind,
      name: x.name as string,
      ...(str(x.client, 80) ? { client: x.client as string } : {}),
      ...(str(x.chat, 120) ? { chat: x.chat as string } : {}),
      state: x.state as RoomPresence['state'],
      ...(Object.keys(where).length ? { where } : {}),
    });
  }
  return out;
}
