# Right-click menus in the Studio

## Sub-features

- One menu per thing, the same items on the desktop (the system's menu) and on the web (drawn by the app, with separators, submenus and the keys that do the same at the row's end): `studio/ui/menu.tsx` `RightMenu`.
- Rail switches and panel headers: the panel's guide, open or close, a window of its own (desktop), and the moves (into another panel as a tab, beside a panel, to the window's edge), on the web too.
- The preview's frame: a right click on an element picks it (unless it is picked) and offers 批注 (M), 引用到对话 (C), 打开, 单独看 (F), 隐藏 (H), 单独导出这个元素…, 复制 id, 取消选中 (Esc); on nothing, 批注这一帧 and 把这一帧引用到对话.
- A library row or card: 打开, 在对话里引用, export, then 移到文件夹 (a submenu of the folders), 重命名… (compositions, assets, components: `rename`, every use follows), 复制名字, and 删除… (compositions, assets, references, marks), which asks first. On several picked rows they act on all of them.
- A message: 复制文字, 引用这条消息, 再编辑一次 (the person's own, back into the composer), 回到这条之前 / its undo, 撤回 (a message still waiting to go in). A reply's code block has a copy button while the pointer is over it.
- A conversation in 所有对话: 打开, 重命名…, 新对话, 删除… (asks first).
- A tick on the play bar: 打开, 跳到这里, 引用到对话, 复制内容, 标为已处理 / 改回待处理.
- A version in 历史: 对比前后, 保留 / 撤回这个版本 (one still waiting), 恢复到这个版本, 回到这次之前, 复制 id.
- A preview tab or a pin: 画幅和帧率, 引用到对话, 复制名字, 导出为视频, 重命名…, 发布, 固定 / 取消固定, where the tabs go, 关闭 and the others.
- The start screen (`studio/features/launch-menus.ts`): a project in 最近 offers 打开, 在新窗口打开 (desktop), 重命名 (`rename_project`), 创建副本… (`duplicate_project`), 在访达中显示 / 在文件夹中显示 (desktop), 复制文件夹路径, 复制 id, 从列表移除 (`forget_project`, the folder stays) and 删除… (`delete_project`): it asks first, naming the project and its folder with what goes (compositions, media, version history, conversations, renders), and moves the folder to the computer's Trash (回收站 / 废纸篓); where that fails, or in the web version, it asks again before deleting for good. A project a window is on (in it, or left for the start screen) is deleted or taken off the list too: the question adds that its windows close (and that the AI's reply in it stops), and on yes its windows close (`close-project.ts`: a project's own window on the desktop; the first window and the web version's tab go back to the start screen with no way back to it) before `delete_project` / `forget_project` with `close: true` stop the reply and let go of its handler, live updates and renderer. The project opened last, which the first window loads behind the start screen at launch, is in no window: it is deleted as any other. A project whose folder is gone offers its path and 从列表移除. A Marketplace project in 发现项目: 打开副本, 复制链接; a cloud project: 打开, 复制文件夹路径. What a menu did shows under the list (`launch-note`), as the start screen covers the toasts.
- On a touch screen (an iPad, a phone) a finger held opens the same menu, drawn by the app; a button inside a menu takes the hold itself, so it opens the menu with `menuOpener` (`onLongPress` on a view inside it).
- A card or row of the palette (Ctrl/⌘+K): 预览 (or 打开), 引用到对话, then the library row's own items; a right click or a held finger on it opens the menu (`menuOpener`: the card takes the hold), a tap still previews.
- Deleting from a menu asks in one dialog (`studio/ui/ask.tsx`); renaming asks for the name there.

## How to get to it (user POV)

Right-click (or hold a finger on) any of the above. Tooltips keep away while a menu is open.

## Driving it with verify-moga

The start screen: `nsh test --target web test/home-menus.test.tsx` in `studio/`, against `moga serve` whose MOGA home (`MOGA_HOME`) lists 留着的片子, 删掉的片子-light, 删掉的片子-dark and 开着的片子-<desktop|ipad>-<light|dark> (`moga new_project <name>` each); it right-clicks (desktop) or holds a finger on (iPad size) a project, cancels a delete, deletes one to the Trash, checks the last project's 删除 works, and deletes a project the window was in after the question says its windows close; pictures in `out/home-menus/`. A project open in a window of its own, deleted from the first window, closes that window: `nsh test test/delete-open-window.test.tsx` (headless, as macOS). Deleting itself, with `close: true` stopping a turn and dropping a handler, is in `test/projects.test.ts`.

Studio, web target, against the seeded project: `nsh test --target web test/menus.test.tsx` in `studio/` right-clicks each place, checks its items, opens the delete question and cancels it, and leaves light and dark pictures in `out/menus/`. The palette's menu: `nsh test test/palette-quote.test.tsx` (headless, the desktop's menu: held and right-clicked) and `nsh test --target web test/palette-quote-shots.test.tsx` (the web's drawn menu, pictures in `out/studio-nsh/palette-quote-*.png`). In a test, rest the pointer on the preview (`hover('id:inspector')`, then `waitFor('id:hovered-box')`) before the right click, as a hand does, so the stage has said what is under it.

## Gotchas

- The desktop's menu is the system's: tests cannot press it; they drive the web target, where each row carries its testID.
- Without a pointer that rested on the frame (the stage answers a hover a moment later), the preview's menu is about the whole frame.
