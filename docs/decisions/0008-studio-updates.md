# 0008 The desktop Studio updates itself with NSH's updater

Date: 2026-12-01 · Status: accepted

## Context

The desktop Studio (ADR 0007) is installed by copying an app. Without updates every fix means sending a new archive
by hand, and people keep running old builds. We want what Sparkle gives macOS apps: check, download, verify,
replace and relaunch, on macOS and Windows (self-signed), with a personal certificate on iOS.

## Options

|                       | NSH `nsh/updater` (0.7)                                                                             | Sparkle / WinSparkle                       | Tauri updater, electron-updater (DSH Desktop) |
| --------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------ | --------------------------------------------- |
| Works in an NSH app   | built in, no capability needed                                                                      | needs an nshm wrapping a dynamic framework | no: other shells                              |
| Check, download, swap | `checkForUpdate`, `downloadUpdate` (resumable, delta patches), `installAndRestart`, `installOnQuit` | yes                                        | yes                                           |
| Prompt                | `promptForUpdate`: Sparkle's dialog (Skip, Later, Install; automatic updates)                       | yes                                        | the app draws it                              |
| Trust                 | Ed25519-signed `latest.json`, HTTPS only, archive SHA-256, macOS code signature                     | EdDSA appcast                              | signed `latest.yml` / minisign                |
| Platforms             | macOS, Windows, Linux install; iOS/Android open the store link (`canInstall: false`)                | macOS / Windows only                       | desktop only                                  |
| Code-only updates     | signed `.nshpkg` packages (`checkForPackage`, `restartToPackage`), also on iOS                      | no                                         | no                                            |

## Decision

Use `nsh/updater`. The Studio (`studio/features/update.tsx`) runs a quiet `promptForUpdate` at start and every
6 hours, and a check the person asks for from 检查更新… in the macOS app menu and from Settings → 版本与更新.
NSH's own prompt does the rest. A development run and the web target never update (`shellInfo().version` is null).

The web version (an open tab or an installed web app) is whatever the site serves, so a reload is its update. The build
names its version (a hash of the built site) in the page and in `/version.json`, never cached; the Studio asks for it
when the page comes back to the front and every half hour, and when it differs the snack bar says MOGA 有新版本了 with
刷新, and stays until pressed (`studio/features/web-update.ts`).

`studio/nsh.json` `"updater"` names the source and the public key of the manifest. The source is this
repository's own GitHub Releases (`"github": "humanharness/moga"`), which is public so that installed apps can read
them without a token; drafts and prereleases are never offered. `scripts/studio-release.ts` does the release: `keys` (once: the update key in `~/.config/moga/keys`,
never committed), `package` on each OS (macOS can sign with a Developer ID and notarize), `upload`, then `publish`,
which writes and signs `latest.json` and uploads it after the archives.

## Consequences

- Raise `version` and `build` in `studio/nsh.json` for every release; the updater offers only newer versions.
- Every release goes through the [release checklist](../release-checklist.md) before `publish`.
- Losing the update key means shipping a new app by hand to every user; keep it in a password manager.
- macOS: an ad-hoc signed app may be stopped by Gatekeeper on other Macs; to ship widely sign with a Developer ID
  and notarize (`package --sign … --notary-profile …`). Windows: the archive is unsigned; trust comes from the signed
  manifest and its SHA-256, and SmartScreen may warn on the first manual download. Windows ships two downloads: the
  installer (`MOGA-<version>-windows-x86_64-setup.exe`, Inno Setup 6 on the packaging machine, per user, no admin),
  which the website offers as `windows-x64` in `releases.json`, and the portable zip as `windows-x64-portable`; the
  updater takes the zip either way.
  Linux: two downloads as well: the AppImage, which the website offers as `linux-x64`, and the `.tar.gz` as
  `linux-x64-portable`. Each updates from its own kind (`linux-x86_64-appimage` and `linux-x86_64` in the manifest): a new
  AppImage takes the place of the old file, under the name the person gave it. It carries GTK 4 for desktops without one
  and uses the system's where there is one (`scripts/linux-appimagetool.sh`).
- Not used yet: code-only `.nshpkg` updates (they need a root key and release certificates, `nsh keygen` /
  `nsh certify`). They are the path for iOS, where an app cannot replace itself.
