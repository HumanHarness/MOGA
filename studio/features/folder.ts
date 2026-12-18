// Opening a project folder with the system's own folder picker, from the start screen's 打开工程. NSH's Picker picks
// files only, so each place asks its own: the desktop app asks the system (macOS: `choose folder`; Windows: the Explorer
// folder dialog, IFileOpenDialog with FOS_PICKFOLDERS) and MOGA remembers the folder (open_project); the web version
// asks the browser (showDirectoryPicker, or a folder input where there is none), reads the folder, and opens a copy of
// it in the tab as a .moga file would (open_pack). Where nothing can ask (Linux, a MOGA on another computer), the start
// screen takes the folder's path typed instead.
import { zipSync } from 'fflate';
import proc, { run } from 'process';
import { t as tr } from 'nsh/i18n';
import { rpc, server, WEB, type ProjectEntry } from '../api';
import { base64 } from '../file-url';
import { powershell } from './engine';
import { COLOUR_CONFIG_EXT } from '../../core/project-colour.ts';

/** What picking gave: the project opened, nothing (the person cancelled), or no picker here (type the path). */
export type FolderPick = ProjectEntry | null | 'unavailable';

/** Asks for a project folder and opens it. Throws what opening it says (no moga.json in it). */
export async function pickProjectFolder(): Promise<FolderPick> {
  if (WEB) return pickInBrowser();
  const dir = await askSystem(tr('launcher.open_prompt'));
  if (dir === 'unavailable' || dir === null) return dir;
  return rpc('open_project', { dir }).catch((e: Error) => {
    throw /no moga\.json/.test(e.message) ? new Error(tr('launcher.not_project')) : e;
  });
}

// ---------------------------------------------------------------- desktop

/** Asks the system for any folder (one to keep projects in, the Home's 添加文件夹): its path, null when cancelled, or
 * unavailable where nothing can ask (the web version, Linux, a MOGA on another computer). */
export const pickFolder = (): Promise<string | null | 'unavailable'> => (WEB ? Promise.resolve('unavailable') : askSystem(tr('launcher.open_prompt')));

/** Local desktop exports ask once before any file is written or composition pinned. */
export async function exportDestination(): Promise<{ to?: string } | null> {
  if (WEB || !localEngine() || (proc.platform !== 'macos' && proc.platform !== 'windows')) return {};
  const dir = await askSystem(tr('export.choose_folder'));
  if (dir === 'unavailable') throw new Error(tr('export.picker_failed'));
  return dir === null ? null : { to: dir };
}

const localEngine = () => /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/.test(server());

/** The folder picked as an absolute path; null when cancelled; unavailable where the system cannot be asked, or where
 * MOGA runs on another computer (a path picked here means nothing there). */
async function askSystem(prompt: string): Promise<string | null | 'unavailable'> {
  if (!localEngine()) return 'unavailable';
  // the dialog waits for the person: no deadline but an hour's
  const long = { timeoutMs: 3_600_000 };
  try {
    if (proc.platform === 'macos') {
      // the prompt goes in as an argument, so no text needs quoting for AppleScript. osascript makes itself the active app
      // first (NSApplication, no Automation prompt), so the dialog takes the keyboard: `tell me to activate` leaves it
      // drawn in front but without focus, and Escape or Return go to the app before
      const r = await run(
        '/bin/zsh',
        [
          '-c',
          `/usr/bin/osascript -e 'use framework "AppKit"' -e 'use scripting additions' -e 'on run argv' -e "current application's NSApplication's sharedApplication()'s activateIgnoringOtherApps:true" -e 'return POSIX path of (choose folder with prompt (item 1 of argv))' -e 'end run' "$1"`,
          'moga',
          prompt,
        ],
        long,
      );
      // cancelling is error -128
      if (r.code !== 0) return /-128/.test(r.stderr) ? null : 'unavailable';
      return clean(r.stdout);
    }
    if (proc.platform === 'windows') {
      const [cmd, args] = powershell(windowsPicker(prompt));
      const r = await run(cmd, args, long);
      if (r.code !== 0) return 'unavailable';
      return clean(r.stdout);
    }
  } catch {
    return 'unavailable';
  }
  return 'unavailable';
}

const clean = (out: string) => {
  const p = out.trim();
  if (!p) return null;
  // `/Users/me/film/` and `C:\film\` without their last separator; a drive or / stays as it is
  return p.length > 1 && !/^[A-Za-z]:\\$/.test(p) ? p.replace(/[\\/]+$/, '') : p;
};

/** The Vista-and-later folder dialog (not the old tree of FolderBrowserDialog), owned by the window in front (MOGA's,
 * pressed a moment ago) so it opens over it. Prints the folder in UTF-8; prints nothing when cancelled. */
const windowsPicker = (prompt: string) => `$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class MogaFolderPicker {
  [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")] class FileOpenDialog {}
  [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IShellItem {
    void BindToHandler(IntPtr pbc, ref Guid bhid, ref Guid riid, out IntPtr ppv);
    void GetParent(out IShellItem ppsi);
    void GetDisplayName(uint sigdnName, [MarshalAs(UnmanagedType.LPWStr)] out string ppszName);
    void GetAttributes(uint sfgaoMask, out uint psfgaoAttribs);
    void Compare(IShellItem psi, uint hint, out int piOrder);
  }
  [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IFileDialog {
    [PreserveSig] int Show(IntPtr parent);
    void SetFileTypes(uint cFileTypes, IntPtr rgFilterSpec);
    void SetFileTypeIndex(uint iFileType);
    void GetFileTypeIndex(out uint piFileType);
    void Advise(IntPtr pfde, out uint pdwCookie);
    void Unadvise(uint dwCookie);
    void SetOptions(uint fos);
    void GetOptions(out uint pfos);
    void SetDefaultFolder(IShellItem psi);
    void SetFolder(IShellItem psi);
    void GetFolder(out IShellItem ppsi);
    void GetCurrentSelection(out IShellItem ppsi);
    void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string pszName);
    void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string pszName);
    void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string pszTitle);
    void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string pszText);
    void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string pszLabel);
    void GetResult(out IShellItem ppsi);
  }
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  public static string Pick(string title) {
    var d = (IFileDialog)new FileOpenDialog();
    uint o; d.GetOptions(out o);
    d.SetOptions(o | 0x20 | 0x40); // FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM
    d.SetTitle(title);
    int hr = d.Show(GetForegroundWindow());
    if (hr == unchecked((int)0x800704C7)) return ""; // cancelled
    if (hr != 0) Marshal.ThrowExceptionForHR(hr);
    IShellItem item; d.GetResult(out item);
    string path; item.GetDisplayName(0x80058000, out path); // SIGDN_FILESYSPATH
    return path;
  }
}
'@
[Console]::Out.Write([MogaFolderPicker]::Pick(${psString(prompt)}))
`;
const psString = (s: string) => `'${s.replace(/'/g, "''")}'`;

// ---------------------------------------------------------------- web

/** A file of the folder picked: where it is in the folder (`/` between parts) and its bytes. */
type Entry = { rel: string; file: File };
type DirHandle = { kind: 'directory'; name: string; values(): AsyncIterable<DirHandle | FileHandle> };
type FileHandle = { kind: 'file'; name: string; getFile(): Promise<File> };
type InputEl = {
  type: string;
  multiple: boolean;
  webkitdirectory: boolean;
  style: { display: string };
  files: ArrayLike<File & { webkitRelativePath: string }> | null;
  addEventListener(e: string, f: () => void, o?: object): void;
  click(): void;
  remove(): void;
};
type PageWindow = {
  showDirectoryPicker?: (o?: object) => Promise<DirHandle>;
  document: { createElement(t: 'input'): InputEl; body: { appendChild(n: unknown): void } };
};

/** What a project folder holds that a copy leaves out: renders and caches (made again where it opens), and what tools
 * keep beside it. */
const SKIP = new Set(['out', '.git', 'node_modules', '.DS_Store', 'Thumbs.db']);
const kept = (rel: string) => !rel.split('/').some((p) => SKIP.has(p));

async function pickInBrowser(): Promise<FolderPick> {
  const picked = await pickInPage('moga-project');
  if (!picked) return null;
  const { files } = picked;
  if (!files.some((f) => f.rel === 'moga.json')) throw new Error(tr('launcher.not_project'));
  const zip: Record<string, Uint8Array> = {};
  for (const f of files) zip[f.rel] = new Uint8Array(await f.file.arrayBuffer());
  // pictures, video and sound are compressed already: stored, not squeezed again
  return rpc('open_pack', { data: base64(zipSync(zip, { level: 0 })) });
}

/** A folder picked in the browser, every file read: its name and its files. `id` lets the browser start where the
 * same kind of pick last ended. */
function pickInPage(id: string): Promise<{ name: string; files: Entry[] } | null> {
  // NSH runs the Studio in a frame of the page: the page asks
  const page = ((globalThis as { top?: PageWindow | null }).top ?? globalThis) as unknown as PageWindow;
  return page.showDirectoryPicker ? viaHandle(page.showDirectoryPicker, id) : viaInput(page);
}

/** A colour configuration's folder picked in the browser (the project settings' 色彩管理): its name and the files a
 * config uses (core/project-colour.ts COLOUR_CONFIG_EXT), with their bytes, to send as set_project_colour's files. */
export async function pickConfigInBrowser(): Promise<{ name: string; files: { path: string; data: string }[] } | null> {
  const picked = await pickInPage('moga-colour');
  if (!picked) return null;
  const files = [];
  for (const f of picked.files.filter((f) => COLOUR_CONFIG_EXT.test(f.rel)))
    files.push({ path: f.rel, data: base64(new Uint8Array(await f.file.arrayBuffer())) });
  return { name: picked.name, files };
}

async function viaHandle(pick: NonNullable<PageWindow['showDirectoryPicker']>, id: string): Promise<{ name: string; files: Entry[] } | null> {
  let root: DirHandle;
  try {
    root = await pick({ id, mode: 'read' });
  } catch (e) {
    if ((e as Error).name === 'AbortError') return null;
    throw e;
  }
  const out: Entry[] = [];
  const walk = async (d: DirHandle, at: string) => {
    for await (const h of d.values()) {
      const rel = at ? `${at}/${h.name}` : h.name;
      if (!kept(rel)) continue;
      if (h.kind === 'directory') await walk(h, rel);
      else out.push({ rel, file: await h.getFile() });
    }
  };
  await walk(root, '');
  return { name: root.name, files: out };
}

/** Browsers without showDirectoryPicker (Firefox, Safari) pick a folder with a folder input: every file comes with
 * its path under the folder picked. */
function viaInput(page: PageWindow): Promise<{ name: string; files: Entry[] } | null> {
  return new Promise((done) => {
    const input = page.document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.webkitdirectory = true;
    input.style.display = 'none';
    page.document.body.appendChild(input);
    const finish = (v: { name: string; files: Entry[] } | null) => {
      input.remove();
      done(v);
    };
    input.addEventListener('cancel', () => finish(null), { once: true });
    input.addEventListener(
      'change',
      () => {
        const all = Array.from(input.files ?? []);
        if (!all.length) return finish(null);
        // `film/compositions/a.json`: the folder picked is the first part
        const entries = all.map((file) => ({ rel: file.webkitRelativePath.split('/').slice(1).join('/'), file })).filter((f) => f.rel && kept(f.rel));
        finish({ name: all[0].webkitRelativePath.split('/')[0], files: entries });
      },
      { once: true },
    );
    input.click();
  });
}
