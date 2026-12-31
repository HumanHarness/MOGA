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
import { toBase64 } from '../../core/base64.ts';
import { powershell } from './engine';
import { pickInPage } from './picked-folder.ts';
import { builtFolder, COPY_FILE_MAX, COPY_MAX, hiddenName, MAX_FILES, sourcePath } from '../../core/codebase-files.ts';
import { onThisComputer } from '../../core/serve-info.ts';
import { FOOTAGE } from './import-types';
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
export const pickFolder = (prompt = tr('launcher.open_prompt')): Promise<string | null | 'unavailable'> =>
  WEB ? Promise.resolve('unavailable') : askSystem(prompt);

/** Local desktop exports ask once before any file is written or composition pinned. */
export async function exportDestination(): Promise<{ to?: string } | null> {
  if (WEB || !localEngine() || (proc.platform !== 'macos' && proc.platform !== 'windows')) return {};
  const dir = await askSystem(tr('export.choose_folder'));
  if (dir === 'unavailable') throw new Error(tr('export.picker_failed'));
  return dir === null ? null : { to: dir };
}

const localEngine = () => onThisComputer(server());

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

async function pickInBrowser(): Promise<FolderPick> {
  const picked = await pickInPage('moga-project');
  if (!picked) return null;
  const { files } = picked;
  if (!files.some((f) => f.rel === 'moga.json')) throw new Error(tr('launcher.not_project'));
  const zip: Record<string, Uint8Array> = {};
  for (const f of files) zip[f.rel] = new Uint8Array(await f.file.arrayBuffer());
  // pictures, video and sound are compressed already: stored, not squeezed again
  return rpc('open_pack', { data: toBase64(zipSync(zip, { level: 0 })) });
}

/** A colour configuration's folder picked in the browser (the project settings' 色彩管理): its name and the files a
 * config uses (core/project-colour.ts COLOUR_CONFIG_EXT), with their bytes, to send as set_project_colour's files. */
export async function pickConfigInBrowser(): Promise<{ name: string; files: { path: string; data: string }[] } | null> {
  const picked = await pickInPage('moga-colour');
  if (!picked) return null;
  const files = [];
  for (const f of picked.files.filter((f) => COLOUR_CONFIG_EXT.test(f.rel)))
    files.push({ path: f.rel, data: toBase64(new Uint8Array(await f.file.arrayBuffer())) });
  return { name: picked.name, files };
}

/** The media of a folder picked in the browser (a page cannot say where the folder is, so its files are sent): null when
 * cancelled. Throws in words when it holds none. */
export async function pickFootageInBrowser(): Promise<{ name: string; files: { name: string; file: File }[] } | null> {
  const picked = await pickInPage('moga-footage', (name) => !hiddenName(name));
  if (!picked) return null;
  const files = picked.files.filter((f) => FOOTAGE.test(f.rel)).map((f) => ({ name: f.rel.split('/').pop()!, file: f.file }));
  if (!files.length) throw new Error(tr('library.footage_none', { name: picked.name }));
  return { name: picked.name, files };
}

/** The source of a product's folder picked in the browser: its name and the files someone wrote (core/codebase-files.ts),
 * with their bytes, to send as link_codebase's files. Throws in words when there is no source, or too much of it. */
export async function pickSourceInBrowser(): Promise<{ name: string; files: { path: string; data: string }[] } | null> {
  const picked = await pickInPage('moga-source', (name) => !hiddenName(name) && !builtFolder(name));
  if (!picked) return null;
  const source = picked.files.filter((f) => sourcePath(f.rel) && f.file.size <= COPY_FILE_MAX);
  if (!source.length) throw new Error(tr('library.code_source_none', { name: picked.name }));
  if (source.length > MAX_FILES || source.reduce((n, f) => n + f.file.size, 0) > COPY_MAX)
    throw new Error(tr('library.code_source_large', { name: picked.name, mb: COPY_MAX >> 20 }));
  const files = [];
  for (const f of source) files.push({ path: f.rel, data: toBase64(new Uint8Array(await f.file.arrayBuffer())) });
  return { name: picked.name, files };
}
