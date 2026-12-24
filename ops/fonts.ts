// The font families installed on this machine, for a text's font: the stage and the renderer run here, so a family
// installed here draws the same in the Studio and in the render. Asked of the system once (macOS: AppKit through
// osascript; Windows: PowerShell; elsewhere: fontconfig), then kept; nothing listed where none of them answers.
import { execFile } from 'node:child_process';

const run = (cmd: string, args: string[]) =>
  new Promise<string>((resolve) =>
    execFile(cmd, args, { timeout: 15000, maxBuffer: 16 * 1024 * 1024, windowsHide: true }, (err, out) => resolve(err ? '' : String(out))),
  );

const MAC = "ObjC.import('AppKit'); JSON.stringify(ObjC.deepUnwrap($.NSFontManager.sharedFontManager.availableFontFamilies))";
// Windows PowerShell writes to a pipe in the console's code page (936 on a Chinese system), not UTF-8, so a family named
// 微软雅黑 came back garbled (#2504): the command sets its output to UTF-8 first.
const WINDOWS =
  '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; Add-Type -AssemblyName System.Drawing; (New-Object System.Drawing.Text.InstalledFontCollection).Families | ForEach-Object { $_.Name }';

/** Family names as the system lists them: one per line, a fontconfig line's first name (before a comma) only. */
export function familiesOf(text: string): string[] {
  const names = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    const name = line.split(',')[0]!.replace(/\\-/g, '-').trim();
    // hidden system faces (.SF NS…) are not for a person to pick
    if (name && !name.startsWith('.')) names.add(name);
  }
  return [...names].sort((a, b) => a.localeCompare(b));
}

let families: Promise<string[]> | null = null;
export function systemFonts(): Promise<string[]> {
  families ??= (async () => {
    if (process.platform === 'darwin') {
      const out = await run('osascript', ['-l', 'JavaScript', '-e', MAC]);
      try {
        return familiesOf((JSON.parse(out) as string[]).join('\n'));
      } catch {
        return [];
      }
    }
    if (process.platform === 'win32') return familiesOf(await run('powershell', ['-NoProfile', '-Command', WINDOWS]));
    return familiesOf(await run('fc-list', [':', 'family']));
  })();
  return families;
}
