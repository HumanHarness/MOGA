# Studio operation requests

Run `node scripts/rpc-inventory.mjs` to list each remaining call with its file and line. At `9e8b87fc`, 97 product files used `op` at 298 sites, covering 215 of the 308 registered operations. Nine fixture files used it at another 39 sites. The public HTTP API also serves plugins and outside clients.

The first batch covers eight operations: `element_params`, `set_param`, `info`, `open_project`, `list_projects`, `working_projects`, `indexed_folders`, and `index_folder`. After merging main at `24d9e8ab`, 279 product and 37 fixture call sites still use `op`, including the new `bake_status` read.

The library batch covers `browse`, `make_folder`, `move_to_folder`, `rename_folder`, `remove_folder` and `tag`. At base `0c1472b5` this migrates 13 product calls and one fixture, leaving 266 product calls and 36 fixtures.

The frame inspection batch migrates both `elements_at` consumers. Single times, lists of times and stretches have distinct result types. At base `b75f00cc` this leaves 264 product calls and 36 fixtures.

The timeline batch migrates all seven `timeline` calls, including the overview, crop inspection, both cover readers and export sizing. At base `52c9928d`, including the nested composition editor, 259 product calls and 36 fixtures remain.

| Slice                             | What to migrate and verify                                                                                                                                                                                                                                  |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Element controls                  | Read `element_params`, write `set_param`, then read the new values in the same window. Typecheck a missing element and an absent result field. Exercise errors, cancellation, keyframes and one write on release.                                           |
| Home                              | List projects, find and index folders, open a project, read its info and working state. Compare root and project-scoped replies.                                                                                                                            |
| Library and timeline              | Migrate browse, search, timeline and item details, then filing and edits. Check empty lists, optional fields, history and query invalidation.                                                                                                               |
| Review, conversations and account | Migrate notes, feedback, conversation lists, settings, Marketplace and account calls by feature. Verify errors with a reference and changes across two windows.                                                                                             |
| Dynamic calls                     | Account actions (update, request public, relist, unlist, delete), sync (pull, save, configure, sync, fetch media, live sync), favorite/unfavorite, real/test checkout, portal/cancel, share/reset/unshare, undo/redo. Narrow each branch before calling it. |
| Render and transport              | Exercise render, still, bake, background jobs and cancellation. Check the separate root-address beta probe, window-scoped keepalive presence notification, and the AI SDK chat stream including stop.                                                       |
| Finish                            | Migrate fixture calls and remove the old Studio client when the inventory is empty. Check discovery, legacy operation names and plain HTTP, including empty bodies.                                                                                         |

The element search batch migrates the palette and the composition's element labels. At base `a800903f`, this leaves 257 product calls and 36 fixture calls. The Studio client accepts element queries with a search string. Folder and mixed-kind searches keep their existing public HTTP contract.

The media batch migrates both lists read on project refresh, `list_media` and `list_references`. At base `feb58b04`, this leaves 255 product calls and 36 fixture calls.

The review batch migrates `list_examples` and `list_templates` on project refresh. At base `384983aa`, this leaves 253 product calls and 36 fixture calls. Each listed example has an address, with `gone: true` when its target is missing. Reading an old `scene` mark returns the nested composition's id in `layer`. Templates list their name, kind, duration, description and optional source example.

The review notes batch migrates `list_notes` and `add_note`, including the play bar fixture. At base `a16a5b70`, 251 product calls and 35 fixture calls remain. A composition note needs a time. A library item can take a note on the whole item. Listing notes also reports their location when available, whose reply is due and how many messages the caller has yet to read.

The note replies batch migrates all five Studio calls to `reply_note`, `resolve_note`, `set_note_status` and `review_note`. At base `1b0af435`, 246 product calls and 35 fixture calls remain. Each write names one composition or library item and returns the updated note.

The feedback handoff batch migrates both Studio calls to `feedback_state` and `hand_feedback`. At base `c08de5f0`, 244 product calls and 35 fixture calls remain. The Studio reads waiting agents and read note ids for one composition or library item. The handoff accepts optional composition, item and id filters together. An empty id list includes every held note matching the other filters. The default destination makes those notes available to agents. Sending to chat quotes only the handed ids in the current window and keeps those notes private to the built-in agent. A handoff creates no history entry.

The judged examples batch migrates all four Studio calls to `mark_example` and `remove_example`. At base `28a5867c`, 240 product calls and 35 fixture calls remain. A mark needs the person's words and the target for its scope. Marking an element returns its id in `layer`. Only listing supplies the address, and reading the example supplies its snapshot. Removing one returns its removed id.

The change review batch migrates all five Studio calls to `changes`, `pending_changes` and `review_change`, including the elements highlighted when an agent's version arrives. At base `db2dece2`, 235 product calls and 35 fixture calls remain. Accepting returns the feedback answered or still waiting. Rolling back reports skipped fields, conflicts and the notes associated with the reverted elements.

The version history batch migrates four product calls and two fixture calls to `history` and `snapshot`. At base `5176c127`, 231 product calls and 33 fixture calls remain. The Studio lists versions newest first without their file trees. Naming a version returns its full commit. Public history queries can also read pending batches, a file at a commit or changes across versions.

The restore and revert batch migrates three product calls and one fixture call. At base `8378f454`, 228 product calls and 32 fixture calls remain. Restoring a whole version, selected files or one element reports the destination version and changed files. With `before`, the destination is the parent. Reverting returns its new commit id, or null when the change is already undone. A conflict rejects the request before any files are changed.

The undo and redo batch migrates the shared keyboard and play bar action and the undo offered after deleting elements. At base `ea7c48ec`, 226 product calls and 32 fixture calls remain. Undo first checks the current tab's visibility. A project undo or redo runs in the window that requested it. Studio has no caller for `undo_state`.

The design tokens and fonts batch migrates three product calls to `list_tokens` and `list_fonts`. At base `bb4d2366`, 223 product calls and 32 fixture calls remain. Studio caches each composition's tokens in its project window and shares installed font families across windows using the same server.

The design token writes batch migrates five product calls and two fixture calls to `put_token` and `delete_token`. The fixture also writes two tokens through the second project's explicit handle. At base `effd03c6`, 218 product calls and 30 fixture calls remain. Dragging previews the token in its project window and releasing a changed value writes one history entry.

The design token import batch migrates the library's one product call to `import_tokens`. At base `33413481`, 217 product calls and 30 fixture calls remain. The request names the source project and goes to the destination window. A conflict lists both values before a person chooses to keep a copy or replace the destination value.

The mention menu batch migrates the two reads of linked codebases and saved sites. At base `608a558c`, 215 product calls and 30 fixture calls remain. Opening @ starts both reads independently in the composer’s window. Narrowing the query searches files after a pause and reuses the two lists.

The source linking batch migrates both library writes, `add_site` and `link_codebase`. At base `19b4bd20`, 213 product calls and 30 fixture calls remain. Site capture and Git cloning run outside the project lock. The window that started the request shows its result and refreshes its library.

The description batch migrates the library editor’s one `describe` call. At base `82c0d569`, 212 product calls and 30 fixture calls remain. Saving returns the item’s ref and fingerprinted, dated description, including any spans and tags. Clearing returns the ref and `removed: true`. Both refresh the library in the window that submitted the description.

The composition navigation batch migrates both product calls to `used_in`. At base `094e88b5`, 210 product calls and 30 fixture calls remain. The preview header lists each nesting element in order. Going up maps the playhead to the chosen instance’s time in its parent and opens that composition in the requesting window. An inline composition already uses its parent’s clock.

The personal curve preset batch migrates the three product calls to `curve_presets`, `save_curve_preset` and `delete_curve_preset`. At base `616f016f`, 207 product calls and 30 fixture calls remain. Personal presets are shared across projects. A completed write updates the list and supersedes older reads in flight. Opening the popover again syncs with the account when available. Project ease tokens and notices stay in their project window.

The missing files batch migrates the three product calls to `missing_media`, `relink_media` and `refetch_media`. At base `22697c9b`, 204 product calls and 30 fixture calls remain. The file picker, upload parts, replacement, refresh and notices belong to the window that opened the dialog. Relinking keeps the media id or rewrites a legacy path. Downloading again restores the file from its Hub package.

The media state batch migrates all six product calls to `media_state`. At base `251ca346`, 198 product calls and 30 fixture calls remain. A path takes precedence over an asset, then a composition. With none, the operation lists the files still to come. Progress events, downloads and subsequent status reads belong to the requesting project window.

The deferred media batch migrates three direct product calls to `fetch_media` and `downloads`, plus the cloud panel’s retry through its shared action. At base `20abc1b3`, 195 product calls and 30 fixture calls remain. The shared action still calls `op` for other cloud operations. The preview, file tab, cloud panel and library retry a failed job in its project window. Automatic reads leave that job for the person to retry. The server lists the requesting project’s downloads and downloads without a project. Cancellation addresses a download by id. Studio polls in the initiating window and keeps the matched id for its progress and stop button.

The file import batch migrates all three product calls to `upload_part` and `import_file`. At base `039097d2`, 192 product calls and 30 fixture calls remain. Picked, dropped and pasted files are imported in order in the receiving project window. Small files travel as data, larger files in parts, and native paths keep their path-based format dispatch. Replacing the project stops subsequent writes and discards stale refreshes and notices.

The project cover batch migrates both product calls to `project_cover` and `set_cover`. At base `4cb8d569`, 190 product calls and 30 fixture calls remain. A saved cover refreshes its project's Home card even after the window switches projects. Refreshes and notices in the editor belong to the window and project that requested the cover.

The project settings and rename batch migrates three product calls and two fixture calls. At base `1ecf8edd`, 187 product calls and 28 fixture calls remain. Reading settings sends an empty object. Saving updates the addressed project's name or about. Home renames the project named by the card's id, and the window that opened its menu receives the result. Neither operation makes a history entry.

The project management batch migrates Home's four product calls to `duplicate_project`, `move_project`, `forget_project` and `delete_project`. At base `911594bc`, 184 product calls and 28 fixture calls remain. Each acts on the project its card's id names, keeps its public answers, refusals and `close` behaviour, and makes no history entry. The request, notice and list reload belong to the window that opened the card's menu, even when the focus moves while the copy's name is asked for.

The project opening batch migrates eight product calls and one fixture call to `new_project`, `open_pack`, `export_project` and `reveal`. At base `90704e92`, 176 product calls and 27 fixture calls remain. `open_pack`'s input moved to `core/operation-rpc.ts` unchanged; its `name` names the copy's folder, and the project keeps the name it was packed with. Exporting and revealing act on the project in the request URL. Home reports a failed reveal in the window that opened the card's menu.

The export queue batch migrates six product calls to `pin`, `render`, `jobs` and `cancel`. At base `5f5d3fcf`, 170 product calls and 27 fixture calls remain. Their inputs live in `core/render-rpc.ts`; the operation registry's shared render fields (`theme`, `element`, `lang`, `background`) come from there too. The Studio keeps its own copies of a job and a rendered video; `test/operation-rpc.types.ts` fails when they drift from `ops/`. `rpc` narrows a background render and one job to a job, and a pin to its name or its release.

The bake batch, made on `feat/timeline` because the timeline work changes the preview's baking, migrates three product calls to `bake_status` and `bake` in `studio/features/bake-preview.ts`: what is baked of the composition in front, a second baked ahead of the playhead, and a bake while playing. Their inputs live in `core/bake-rpc.ts`; on the macOS lossless engine each answers its seconds' frames too. At base `f1c77f48` of `feat/timeline`, 166 product calls and 27 fixture calls remain there, which main's batches already moved; once this branch lands on main none remain, and the `op` export can go.

For each slice, share the operation's JSON Schema and its result with the registry handler and the Hono client. Use the window's current base and platform fetch; preserve logging, cache invalidation, cancellation and error references. Route execution through `registry.run` for validation, history, permissions and sync. The browser engine's worker messages, stage, files and SSE retain their own protocols. Run `pnpm typecheck`, `nsh check studio`, `pnpm lint` and the affected HTTP, Web and Studio tests.
