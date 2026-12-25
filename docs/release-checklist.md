# Desktop release checklist

What is done for every version before `studio-release.ts publish`, on macOS, Windows and Linux alike. [0008](decisions/0008-studio-updates.md) says how releases work, and the top of `scripts/studio-release.ts` lists its commands.

## Packaging

- [ ] `package` ran on each OS and said `checked: the packed MOGA exports text`. It unpacks the MOGA the app carries away from the checkout, exports a video with Latin and Chinese text, and fails when either is missing (#2724).
- [ ] `package` also wrote the engine's npm package beside each archive (`moga-studio-<platform>-<arch>-<version>.tgz`), and `upload` put it in the GitHub release.
- [ ] No `not checked` line is left. Packaging on an Apple silicon Mac does not check the Intel app: do the next section with it on an Intel Mac or under Rosetta.

## The app itself

With each package that will be published (the two Mac apps, the Windows installer and zip, the Linux AppImage and `.tar.gz`), on a computer or account with no MOGA checkout and no `MOGA_*` variables set:

- [ ] It opens, and its MOGA starts.
- [ ] A project with Latin and Chinese text and a video clip is exported from the Studio. **Watch the exported file**: the text is there. The preview can be right when the export is not.
- [ ] A still of the same film has its text.
- [ ] The version published before it updates to it and restarts. The first version of a kind of package has none to update from: say so in the release's issue.

## npm and Docker

After the GitHub release is published:

- [ ] The npm token of the `npm-release` environment may publish `moga-studio` and the four engine packages (`moga-studio-darwin-arm64`, `-darwin-x64`, `-linux-x64`, `-win32-x64`).
- [ ] The workflow "Publish to npm and the MCP Registry" ran. It installs the package with the Linux engine, draws a still with text, and fails when the text is missing or an engine is not in the release.
- [ ] On a Mac and on Windows, with no `MOGA_*` variables: `npx -y moga-studio@latest doctor` finds the engine, and `still` of a film with text shows it.
- [ ] `docker build -t moga .` and `node scripts/docker-check.ts moga` pass.
