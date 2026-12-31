# Adding assets, and finding a person's own files

## Sub-features

- `search { kind: "computer_file", q, filter: { dir, kind } }` (`find_media`): footage, pictures and sounds on this computer, newest first. It reads a level at a time, so a folder near the top is found before a deep one, and it leaves out what macOS and Windows keep for apps.
- Before a project is picked, an agent can `search` for projects, computer files, Hub packages and `skill:` guides. Everything else says to pick one.
- `look { file: [paths] }`: up to 16 pictures and videos not yet in the project, numbered in one sheet; one video at `t` or over `from`/`to`. Nothing is imported.
- `import_file { path: <folder> }`: a folder that holds videos, with no model or page in it, has its videos linked where they are and the rest copied under `media/<folder>/`. All of it is filed in a library folder of the same name, subfolders kept. It answers `items` (kind, id, src) and `unread`. `copy: true` copies the whole folder. A folder of code is linked as a codebase; a folder about a 3D model or a page is copied whole.
- Studio library: with no footage, picture or sound in the project, a card at the top says how to add some and what to do next (添加文件, 添加文件夹). 添加素材's arrow has 添加素材文件夹… and 引用代码文件夹…. The desktops ask with the system's folder picker, and take a typed path where there is none (Linux, a MOGA on another computer). In a browser the folder's media files are sent.
- A video, picture or sound dragged from the library goes on the timeline (`add_elements` takes `media:<id>` or the path the library lists).

## How to get to it (user POV)

Library › the card at the top of a new project, 添加素材 and its arrow, or drag files or a folder onto the library.

## Driving it with verify-moga

```bash
node cli/moga.ts find_media --dir ~/Movies --kind video | jq '.[0:3]'
node cli/moga.ts look --project $RUN/project --file ~/Movies/a.mp4
node cli/moga.ts import_file --project $RUN/project --path ~/Movies/shoot | jq '{folder, items: [.items[] | {kind, src}], unread}'
```

Studio: open a new project and press `rail-library`; `library-first` shows. Drop a folder of footage on `library-drop`: a folder tile of its name appears and the card goes. Open it and drag a video onto the timeline. Run `studio/test/import.test.tsx`, `test/import.test.ts` and `test/mcp.test.ts`.

## Gotchas

- A folder dropped on the page in a browser does not arrive: use 添加文件夹 there.
- In a browser the files of a folder land side by side, so two of the same name in different subfolders clash. The second says so and can be retried after a rename.
- Camera sidecar files (`.lrf`, `.thm`, `.xmp`) are left out of a footage folder.
