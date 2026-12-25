# MOGA

Agent-first motion graphics. Claude Code, Codex or any MCP client writes a composition as JSON, lints it in light and dark, looks at the frames it rendered and makes an MP4, all headless. One operation registry drives the MCP server, the CLI and the Studio, so an agent can do anything a person can.

Source, the desktop Studio and the full guide: [github.com/humanharness/moga](https://github.com/humanharness/moga) · [中文](https://github.com/humanharness/moga/blob/main/README.zh-CN.md)

## Add it to your agent

Claude Code:

```bash
claude mcp add moga -s user -- npx -y moga-studio@latest mcp
```

Codex (`~/.codex/config.toml`):

```toml
[mcp_servers.moga]
command = "npx"
args = ["-y", "moga-studio@latest", "mcp"]
```

Any other MCP client (Claude Desktop, Cursor, VS Code, ...):

```json
{
  "mcpServers": {
    "moga": { "command": "npx", "args": ["-y", "moga-studio@latest", "mcp"] }
  }
}
```

One server works across projects: `new_project`, `list_projects`, `use_project` and `open_project` pick the one it works on, and `import_file` brings in files from your computer. Rendered frames come back as images, so the agent sees what it made. Pass `--project <folder>` to start on a project folder (one with `moga.json`). `@latest` makes npx check npm for the newest MOGA each time it starts, instead of reusing the copy it cached the first time.

## What it needs once

`npx -y moga-studio doctor` checks all of it and prints the command for anything missing; `npx -y moga-studio doctor --fix` downloads Chromium for you. Agents call the same check as the `doctor` tool, and `moga serve` shows it on the Studio's start screen.

- **Node.js 26 or newer.**
- **Chromium for Playwright.** MOGA renders every frame in a headless Chromium. The first render tells you if it is missing; download it once with:

  ```bash
  npx -y playwright@1.66.0 install chromium
  ```

- **ffmpeg** on your `PATH`, to encode MP4s, read video footage and compare against references: `brew install ffmpeg` (macOS), `sudo apt install ffmpeg` (Debian, Ubuntu) or `winget install ffmpeg` (Windows).

## The command line

The same operations run from a shell:

```bash
npx -y moga-studio help                        # every operation
npx -y moga-studio doctor                      # what is missing here, and how to install it
npx -y moga-studio new-project --name teaser   # a project to start from
npx -y moga-studio lint teaser                 # scene lint: data and render rules, light and dark
npx -y moga-studio still teaser 4.4 --theme dark
npx -y moga-studio render teaser               # MP4
npx -y moga-studio serve                       # the browser Studio at http://127.0.0.1:8790/
```

One `moga serve` runs on a computer: a second one, or the desktop app, uses the one that runs already. It prints the address to open, which has a key in it: other users of the computer cannot open your projects without it. If port 8790 is taken it listens on another.

`npm install -g moga-studio` gives you a `moga` command instead of `npx -y moga-studio` (`npm update -g moga-studio` keeps it current).

## License

MIT
