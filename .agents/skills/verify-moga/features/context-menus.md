# Right-click menus in the Studio

## Sub-features

- One menu per thing, the same items on the desktop (the system's menu) and on the web (drawn by the app, with separators, submenus and the keys that do the same at the row's end): `studio/ui/menu.tsx` `RightMenu`.
- Rail switches and panel headers: the panel's guide, open or close, a window of its own (desktop), and the moves (into another panel as a tab, beside a panel, to the window's edge), on the web too.
- The preview's frame: a right click on an element picks it (unless it is picked) and offers 批注 (M), 引用到对话 (C), 打开, 单独看 (F), 隐藏 (H), 单独导出这个元素…, 复制 id, 取消选中 (Esc); on nothing, 批注这一帧 and 把这一帧引用到对话.
- A library row or card: 打开, 在对话里引用, export, then 移到文件夹 (a submenu of the folders), 重命名… (compositions, assets, components: `rename`, every use follows), 复制名字, and 删除… (compositions, assets, references, marks), which asks first. On several picked rows they act on all of them.
- A message: 复制文字, 引用这条消息, 再编辑一次 (the person's own, back into the composer), 回到这条之前 / its undo, 撤回 (a message still waiting to go in). A reply's code block has a copy button while the pointer is over it.
- A conversation in 所有对话: 打开, 重命名…, 新对话, 删除… (asks first).
- A tick on the play bar and a row in 反馈与历史: 打开, 跳到这里, 引用到对话, 复制内容, 标为已处理 / 改回待处理.
- Deleting from a menu asks in one dialog (`studio/ui/ask.tsx`); renaming asks for the name there.

## How to get to it (user POV)

Right-click (or hold a finger on) any of the above. Tooltips keep away while a menu is open.

## Driving it with verify-moga

Studio, web target, against the seeded project: `nsh test --target web test/menus.test.tsx` in `studio/` right-clicks each place, checks its items, opens the delete question and cancels it, and leaves light and dark pictures in `out/menus/`. In a test, rest the pointer on the preview (`hover('id:inspector')`, then `waitFor('id:hovered-box')`) before the right click, as a hand does, so the stage has said what is under it.

## Gotchas

- The desktop's menu is the system's: tests cannot press it; they drive the web target, where each row carries its testID.
- Without a pointer that rested on the frame (the stage answers a hover a moment later), the preview's menu is about the whole frame.
- History rows and preview tabs keep their own menus until their redesigns land (issue #402, items 8 and 9).
