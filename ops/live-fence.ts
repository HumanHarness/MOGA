// What a chat ask's run leaves when its lease ended before it did (sync.md#chats, formal/agent/Takeover.tla HomeWrite):
// the room took none of what it wrote after that, so the files it changed are kept aside on the home under
// .moga/fenced/<ask>/ (never synced), go back to the room's, and the conversation records that the request ran, the
// commits that landed under the lease, and that the rest was not written.
import fs from 'node:fs';
import path from 'node:path';
import type { Ask, Landed, LeaseWhy } from '../core/sync-patch.ts';

/** Copies these project files (relative) aside for this ask; answers where (relative, with /) and which. */
export function keepAside(dir: string, ask: Ask, files: string[]): { dir: string; files: string[] } {
  const aside = path.join('.moga', 'fenced', ask.id);
  for (const f of files) {
    const abs = path.join(dir, f);
    if (!fs.existsSync(abs)) continue;
    fs.mkdirSync(path.dirname(path.join(dir, aside, f)), { recursive: true });
    fs.copyFileSync(abs, path.join(dir, aside, f));
  }
  return { dir: aside.split(path.sep).join('/'), files };
}

/** Writes what happened into the ask's conversation (as the room has it, with the person's message when it is not
 * there); answers the conversation's file (relative). code: its words in the Studio (core/error-code.ts). */
export function noteFenced(dir: string, ask: Ask, why: LeaseWhy, landed: Landed[], kept: { dir: string; files: string[] }): string {
  const rel = `chats/${ask.chat}.json`;
  const abs = path.join(dir, rel);
  let chat: { id: string; messages: Record<string, unknown>[] } = { id: ask.chat, messages: [] };
  try {
    chat = JSON.parse(fs.readFileSync(abs, 'utf8'));
  } catch {}
  chat.messages ??= [];
  if (!chat.messages.some((m) => m.id === ask.id)) chat.messages.push({ id: ask.id, role: 'user', text: String(ask.input.text ?? ''), at: ask.at });
  const revoked = why === 'access';
  chat.messages.push({
    id: `${ask.id}-fenced`,
    role: 'agent',
    text: '',
    at: new Date().toISOString(),
    status: 'error',
    error: revoked
      ? 'this request ran, but its sender may no longer edit the project: its result was not written'
      : 'this request ran, but it was cancelled or taken over meanwhile: its result was not written',
    code: revoked ? 'ask/revoked' : 'ask/fenced',
    ...(landed.length ? { commits: landed } : {}),
    ...(kept.files.length ? { kept } : {}),
  });
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, JSON.stringify(chat, null, 2) + '\n');
  return rel;
}
