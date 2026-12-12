// Where the keys of the model services a person brings (providers.ts) are kept: in the system's own store for secrets
// when this computer has one, not as plain text in providers.json, which anything running as the person can read (a
// script, a package's install step, another agent with file tools), and which a backup or a synced folder copies.
//   macOS    the login keychain, through `security` (the key goes on its standard input, never on a command line)
//   Windows  DPAPI, through PowerShell: the key is encrypted for this Windows user and kept, encrypted, in the file
//   Linux    the Secret Service (GNOME Keyring, KWallet), through `secret-tool`, when it is installed and running
// Anywhere else (the web version's and the phone app's browser storage, a server with no keyring) the key stays in the
// file as before. The file then holds a marker in the key's place: `@keychain` (the store has it) or `dpapi:<base64>`.
// Each key is read from the store once per process. A key that is still plain text is moved into the store the next
// time the file is written.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import os from 'node:os';

export type SecretStore = {
  /** What it is, for the log and Settings. */
  name: 'keychain' | 'dpapi' | 'secret-service';
  /** The value to keep in the file in the key's place. */
  put(account: string, key: string): string;
  /** The key, from what the file keeps in its place; undefined when the store has none. */
  get(account: string, kept: string): string | undefined;
  remove(account: string): void;
};

/** A value in the file that stands for a key kept elsewhere. */
export const KEPT = '@keychain';
const DPAPI = 'dpapi:';
export const isMarker = (v: string | undefined) => !!v && (v === KEPT || v.startsWith(DPAPI));

const SERVICE = 'MOGA model service';
const run = (cmd: string, args: string[], input?: string) =>
  spawnSync(cmd, args, { input, encoding: 'utf8', timeout: 15_000, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });

// `security -i` reads its commands from standard input: a double-quoted argument, with \ and " escaped
const quoted = (s: string) => `"${s.replace(/[\\"]/g, (c) => `\\${c}`)}"`;
const keychain: SecretStore = {
  name: 'keychain',
  put(account, key) {
    const r = run('security', ['-i'], `add-generic-password -U -s ${quoted(SERVICE)} -a ${quoted(account)} -w ${quoted(key)}\n`);
    if (r.status !== 0 || r.stderr.trim()) throw new Error(`the keychain did not keep the key: ${r.stderr.trim() || r.status}`);
    // read back: a key the interactive mode took apart otherwise (a quote in it) is not taken for kept
    if (keychain.get(account, KEPT) !== key) throw new Error('the keychain kept another value than the key');
    return KEPT;
  },
  get(account) {
    const r = run('security', ['find-generic-password', '-s', SERVICE, '-a', account, '-w']);
    return r.status === 0 ? r.stdout.replace(/\n$/, '') || undefined : undefined;
  },
  remove(account) {
    run('security', ['delete-generic-password', '-s', SERVICE, '-a', account]);
  },
};

const PS = ['-NoProfile', '-NonInteractive', '-Command'];
const PROTECT =
  'Add-Type -AssemblyName System.Security; $t=[Console]::In.ReadToEnd(); [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($t), $null, "CurrentUser"))';
const UNPROTECT =
  'Add-Type -AssemblyName System.Security; $t=[Console]::In.ReadToEnd().Trim(); [Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($t), $null, "CurrentUser"))';
const dpapi: SecretStore = {
  name: 'dpapi',
  put(_account, key) {
    const r = run('powershell', [...PS, PROTECT], key);
    const b64 = r.stdout.trim();
    if (r.status !== 0 || !b64) throw new Error(`Windows did not encrypt the key: ${r.stderr.trim() || r.status}`);
    return DPAPI + b64;
  },
  get(_account, kept) {
    if (!kept.startsWith(DPAPI)) return undefined;
    const r = run('powershell', [...PS, UNPROTECT], kept.slice(DPAPI.length));
    return r.status === 0 ? r.stdout.replace(/\r?\n$/, '') || undefined : undefined;
  },
  remove() {},
};

const secretService: SecretStore = {
  name: 'secret-service',
  put(account, key) {
    const r = run('secret-tool', ['store', `--label=${SERVICE} (${account})`, 'service', SERVICE, 'account', account], key);
    if (r.status !== 0) throw new Error(`the Secret Service did not keep the key: ${r.stderr.trim() || r.status}`);
    if (secretService.get(account, KEPT) !== key) throw new Error('the Secret Service kept another value than the key');
    return KEPT;
  },
  get(account) {
    const r = run('secret-tool', ['lookup', 'service', SERVICE, 'account', account]);
    return r.status === 0 ? r.stdout.replace(/\n$/, '') || undefined : undefined;
  },
  remove(account) {
    run('secret-tool', ['clear', 'service', SERVICE, 'account', account]);
  },
};

/** Whether `secret-tool` is installed and a Secret Service answers (a server with no desktop has none). */
function secretServiceRuns(): boolean {
  const r = run('secret-tool', ['search', 'service', SERVICE]);
  return (
    !r.error && r.status !== null && !/not provided by any \.service|Cannot autolaunch|No such secret/i.test(r.stderr) && (r.status === 0 || r.status === 1)
  );
}

let chosen: SecretStore | null | undefined;
/** This computer's store, or null where keys stay in the file. `MOGA_KEY_STORE=file` keeps them in the file. */
export function secretStore(): SecretStore | null {
  if (chosen !== undefined) return chosen;
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  const platform = os.platform() as string;
  chosen =
    env?.MOGA_KEY_STORE === 'file' || platform === 'browser'
      ? null
      : platform === 'darwin'
        ? keychain
        : platform === 'win32'
          ? dpapi
          : platform === 'linux' && secretServiceRuns()
            ? secretService
            : null;
  return chosen;
}
/** Tests put a store of their own in place (or null, for the file). */
export function useSecretStore(store: SecretStore | null) {
  chosen = store;
  cache.clear();
}

/** The store's name for a service's key: the service and which MOGA home it is of, so two homes (a test's, another
 * person's account on this computer under one login) keep their keys apart. */
export const accountOf = (home: string, id: string) => `${id}@${createHash('sha256').update(home).digest('hex').slice(0, 10)}`;

const cache = new Map<string, string>();
/** The key the file's value stands for: a plain key as it is, a marker read from the store (once per process). */
export function reveal(account: string, kept: string): string | undefined {
  if (!isMarker(kept)) return kept;
  const was = cache.get(account);
  if (was !== undefined) return was;
  const store = secretStore();
  const key = store?.get(account, kept);
  if (key !== undefined) cache.set(account, key);
  if (key !== undefined && kept.startsWith(DPAPI)) keptDpapi.set(account, kept);
  return key;
}
/** The value to write in the file for a key: a marker once the store has it, the key itself where there is no store
 * (or the store refused it). */
export function keep(account: string, key: string): string {
  const store = secretStore();
  if (!store) return key;
  if (cache.get(account) === key) return store.name === 'dpapi' ? (keptDpapi.get(account) ?? put(store, account, key)) : KEPT;
  return put(store, account, key);
}
const keptDpapi = new Map<string, string>();
function put(store: SecretStore, account: string, key: string): string {
  try {
    const v = store.put(account, key);
    cache.set(account, key);
    if (v.startsWith(DPAPI)) keptDpapi.set(account, v);
    return v;
  } catch {
    return key;
  }
}
/** Forgets a key the store keeps. */
export function forget(account: string) {
  cache.delete(account);
  keptDpapi.delete(account);
  secretStore()?.remove(account);
}
