# Desktop release checklist

What is done for every version before `studio-release.ts publish`, on macOS, Windows and Linux alike. [0008](decisions/0008-studio-updates.md) says how releases work, and the top of `scripts/studio-release.ts` lists its commands.

## Packaging

- [ ] `package` ran on each OS and said `checked: the packed MOGA exports text`. It unpacks the MOGA the app carries away from the checkout, exports a video with Latin and Chinese text, and fails when either is missing (#2724).
- [ ] No `not checked` line is left. Packaging on an Apple silicon Mac does not check the Intel app: do the next section with it on an Intel Mac or under Rosetta.

## The app itself

With each package that will be published (the two Mac apps, the Windows installer and zip, the Linux AppImage and `.tar.gz`), on a computer or account with no MOGA checkout and no `MOGA_*` variables set:

- [ ] It opens, and its MOGA starts.
- [ ] A project with Latin and Chinese text and a video clip is exported from the Studio. **Watch the exported file**: the text is there. The preview can be right when the export is not.
- [ ] A still of the same film has its text.
- [ ] The version published before it updates to it and restarts. The first version of a kind of package has none to update from: say so in the release's issue.
