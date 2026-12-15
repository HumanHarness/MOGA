# Whole projects on MOGA Hub

## Sub-features

- `cloud-save`, `cloud-open`, `cloud-pull`, `cloud-projects`, `cloud-delete`: a private cloud save of the whole project (chats and version history included), opened on another computer.
- `set-cloud-sync`, `cloud-sync`, `cloud-sync-status`: auto sync. With it on, `moga serve` and `moga mcp` save each project when it changes and take in another computer's saves; a writing CLI command syncs before it ends. Both changed: a conflict, nothing overwritten.
- A composition or asset deleted on another device or by a cloud agent (live sync) closes its preview tabs and pins here, the others stay: the Studio hears of every file a change wrote, and asks what is left each time its event stream (re)connects. One renamed there (or here) keeps its tabs and pin under the new name: the last commit that removed its file wrote the same content at the new name (`history`, `tabs-gone.ts renamedTo`). `test/live-delete-tabs.test.ts`; `studio/test/remote-delete.test.tsx` against `moga serve` on 8796 with its own `MOGA_HOME` (another `moga serve` on 8790 sharing the home answers the Studio otherwise).
- `link`, project links (`core/place-link.ts`, `studio/features/place.ts`): the web version's address names the project, the tab in front and the change looked at (`?local=…&c=…&diff=…`), so a reload stays there; `moga://open?…` opens the same in the desktop app; `link { composition, diff }` hands an agent those links. Drive it on the web build (`pnpm web:build`, `vite preview`): open `/?local=<id>&c=<composition>` in a new tab (past the start screen, into the tab), reload (still there), open `&diff=<commit>` (the compare, kept on reload), close the compare (`diff` leaves the address), press the logo (the address is `/`). `test/place-link.test.ts`.
- Sharing a project is publishing it to the Marketplace as a project package ([project-packages.md](project-packages.md)); the start screen's 发现项目 lists those.

## How to get to it (user POV)

The library's control bar (above its search): the cloud status (存到云端 / 同步中 with a turning ring / 已同步 / 同步冲突; signed in only; a press syncs now) and the 工程 menu (打包, 复制到工程文件夹, 发布到素材市场（工程包）…). 导出 shows beside 添加素材 only while compositions, 素材 or components are picked. The start screen: 我的云端项目 and 发现项目 (the Marketplace's projects, opened with hub_import). Settings › 账号 › 云同步: the switch, the last sync, and 打开云端版本 / 保留这台的 on a conflict (also a notice in the project window).

## Driving it with verify-moga

Run a Hub on this computer and sign in to it, never to the live one: `node scripts/hub-local.ts --sign-in-as Vain --projects` (port 8788), then with the run's home `MOGA_HUB_URL=http://127.0.0.1:8788 node cli/moga.ts hub-sign-in --wait true --project $RUN/project`. Unset `MOGA_HUB_TOKEN`: it signs in as MOGA itself and wins over the session.

Two computers are two MOGA homes signed in as the same person. Save on one (`cloud-save` or `cloud-sync`), `cloud-open <id>` on the other, change a file on both and `cloud-sync` answers `conflict` without touching either; `cloud-save --force` settles it.

The Agent journey (latest DeepSeek on OpenCode Go, see [agent-conversation.md](agent-conversation.md)): 「把这个工程保存到云端」 calls `cloud_save`; 「把这个工程发布到素材市场」 calls `hub_publish { whole_project: true }`; on the second home 「把我自己的云存档打开」 calls `cloud_projects` then `cloud_open`, and the opened project's `chats/` holds the conversation with its thinking.

Studio: `studio/test/cloud-open-shots.test.tsx` (a cloud card on the Home opened: its bar and `正在下载 3 MB / 30 MB · 9%` follow the server's `cloud:<id>` download, the import module's job; behind a slow front for the local Hub, two cloud projects Tobs and Tobs Dark saved from another home), `studio/test/cloud-open-later-shots.test.tsx` (the same setup, each project with a 30 MB video: 3 s after the press the project is open and the library shows the video coming with its bar; on main the card was still at 6%), `studio/test/cloud-shots.test.tsx` (start screen, the 工程 menu, the publish dialog) and `studio/test/cloud-sync-shots.test.tsx` (a conflict, in Settings and as a notice) against `moga serve` on such a project.

## Gotchas

- `hub/local.ts` keeps everything in memory: restarting the local Hub forgets sessions and projects, and the homes' bindings point at nothing.
- The Agent's file tools see only its own project: after `cloud_open` it cannot read the opened project's files from the same conversation.

### Verify a fresh 1.0 copy

Use disposable projects. Run `node --test test/live-project-files.test.ts test/live-project-dependencies.test.ts test/branches.test.ts test/feedback-recall.test.ts`.

1. Start two live copies of a JSON composition. Convert one to TSX. Check that a pre-1.0 peer cannot remove the new file, including after restart. A current peer can still delete it deliberately. Run the old peer only against an isolated candidate room.
2. Import a source package, save a layer preset and use a named token file and a flat TSX component. Verify a new live copy compiles the importing composition and can list the preset. Change the project while connected and check again on a fresh copy.
3. Reopen four pinned branches from the same Chat after moving a branch forward. Check the four sources, order and times. Recall feedback on a peer without local history after changing the composition. Compile the saved version using its own sources.
4. Compare with a full private cloud save opened in a new folder. Record the client and Hub revisions separately. A local room test cannot confirm that the deployed Hub has the compatibility check.

## Project write coverage

Run `node --import ./test/home.ts --test test/sync-coverage.test.ts test/live-project-*.test.ts test/live-undo.test.ts test/live-delete-tabs.test.ts test/live-sync-media.test.ts test/cloud-sync.test.ts`. Use two clean copies and the local Hub to verify a new file type. Check the second copy can use it and follow edits and deletion in both directions. Reconnect with an older save and confirm it cannot resurrect deleted files. On a mixed-version room verify that a client missing required support cannot edit it. Keep deployment and cross-device evidence separate from these local checks.

## Check two edits from the same revision

Run `node --import ./test/home.ts --test test/collaboration-races.test.ts test/live-undo-delivery.test.ts test/collaboration-schedule.test.ts`.
In a disposable project check both arrival orders with a third copy joining afterwards. Keep both first replies, distinct tags and different translations. An undo racing a peer's edit must keep the peer's value and reverse only independent fields. Repeat with a lost acknowledgement. Check the sender's history after the correction. See [the replay commands](../../../../docs/agents/collaboration.md#replay-delivery-independently-of-editing).
