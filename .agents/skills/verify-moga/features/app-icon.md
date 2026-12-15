# App icon

The icon the Dock (macOS) or the windows and taskbar button (Windows) show while the desktop Studio runs, picked in Settings → Appearance and kept on this device (`moga.app-icon` in the Studio's storage).

## Sub-features

- **Follow the theme** (default): the theme colour's icon, its dark one while the Studio shows dark.
- **Windows notification area**: the tray icon follows the same choice. Click it to bring the last active project window forward. Its context menu also offers Quit.
- **Vivid**: the theme colour's vibrant primary as the tile, in light and dark.
- **Fixed looks**: graphite, onyx, porcelain, aluminium (`chrome`), paper, smoked glass.
- The pictures come from `scripts/app-icons.ts` (previews in `studio/art/icons/`, native sizes in `studio/ext/moga-native/icons/`); the switch is the Studio's own Rust (`studio/ext/moga-native`, `AppIcon.set`), linked on macOS, Windows and Linux (the icon switch works on macOS and Windows).

## How to get to it (user POV)

Settings → Appearance → App icon, under the theme colour and its variant. The row shows only where the icon can change (the desktop app on macOS and Windows), not on the web or Linux.

## Driving it with verify-moga

Needs the desktop app on a Mac or a Windows PC (`pnpm studio`, or `nsh test --target macos`): press `id:app-icon-<choice>` (`theme`, `vivid`, `graphite`, `onyx`, `porcelain`, `chrome`, `paper`, `glass`) and look at the Dock or the taskbar. Change the theme colour (`id:scheme-forest-green`) or the appearance with `theme` picked: the icon follows. Restart: the choice comes back.

## Gotchas

- macOS: the Dock shows the picked icon only while MOGA runs; quit, the Dock and Finder show the packaged one (changing the bundle would break its signature and updates).
- On Windows, open two projects in the per-user installation. Pick vivid, then onyx, then vivid again. Check the tray and the artwork in the single running taskbar group. Allow eight seconds after the last choice for Explorer to index the updated Start menu shortcut and refresh the group.
- The Studio shows no export progress on the Dock or the taskbar: on macOS, NSH's progress replaced the picked icon.
- Redraw the icons with `node scripts/app-icons.ts` after the tile, the mark or the theme colours change, and commit the PNGs.
