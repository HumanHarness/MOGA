# Documents: a PDF, Word file or notes as material to read

## Sub-features

- `import_file <file.pdf | file.docx | file.txt | notes.md>`: the words are taken out once, by page, under `documents/<name>/` (`text.md` with `<!-- page N -->` lines, `document.json` with the outline and page count). A PDF's bookmarks are its outline; a Word file's headings (by style name or outline level, so Chinese Word's numbered styles work), list items and table rows come out as Markdown, with the pages Word last broke it into. An `.md` that names itself in front matter (or a `SKILL.md`) is still a skill.
- `read_document <name> [--pages 3-5 | --heading words | --q words] [--max n]`: a stretch, each page after `[p.N]`, never more than `max` characters (default 10,000), with `more` saying where to read on; `q` gives the passages holding every word, each with its page.
- `lookup document:<name>`: the outline with pages and all of it (up to 8,000 characters) or its opening; `lookup document:<name>#p3` that page in full.
- `search <word>`: a document is found by any word in it (kind `document`); `browse` lists it (`文档 · PDF · 3 页`).
- `remove document <name>` (`delete_document`).
- In a conversation, @ a document (or drop one on the conversation): the message carries `<mention kind="document">` with the outline, and the text or the opening and how to read on.

## How to get to it (user POV)

Drop a PDF or Word file on the library or the conversation, then ask "基于这个文档做一个说明视频". The library lists it with a document icon; @ in the composer finds it by name or title.

## Driving it with verify-moga

```bash
node cli/moga.ts import_file --path $PWD/brief.pdf --project $RUN/project   # { kind: "document", name, pages, chars }
node cli/moga.ts read_document brief --pages 2 --project $RUN/project       # [p.2] …
node cli/moga.ts read_document brief --q "pro plan" --project $RUN/project  # the passages, each with [p.N]
node cli/moga.ts lookup document:brief#p2 --project $RUN/project
node cli/moga.ts search dollars --project $RUN/project                      # document:brief first
```

Proof: `test/documents.test.ts` builds a PDF and a Word file in memory and checks every step above.

## Gotchas

- A scanned PDF has no words: it comes in with `scanned: true`, and `read_document` says it cannot read it yet (reading pages as pictures is the next step).
- A Word file has pages only where Word saved where it broke them (`lastRenderedPageBreak`, or a hard page break); otherwise it is one page and is read by heading or words.
- A part of a PDF read by heading ends on the page before the next heading's page.
