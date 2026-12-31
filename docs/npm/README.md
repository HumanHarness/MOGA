# MOGA

Agent-first motion graphics. DeepSeek Harness, Claude Code, Codex or any MCP client writes a composition as TSX, checks it, looks at the frames it rendered and makes an MP4, all headless. One operation registry drives the MCP server, the CLI and the Studio, so an agent can do anything a person can.

Source, the desktop Studio and the full guide: [github.com/humanharness/moga](https://github.com/humanharness/moga) · [中文](https://github.com/humanharness/moga/blob/main/README.zh-CN.md)

## Add it to your agent

DeepSeek Harness: open **Plugins → Add plugin** and enter `moga-studio`, or run

```bash
npx @deepseek-ai/dsh plugin --profile web add moga-studio
```

Then start a new session and say what film you want. MOGA is a plugin of the harness, so there is no MCP server to configure.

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

One server works across projects: `new_project`, `list_projects`, `use_project` and `open_project` pick the one it works on, and `import_file` brings in files, or a whole folder of footage, from your computer. Before a project is picked, `search` with kind `computer_file` finds your videos, pictures and music by name or folder. `look` shows the agent several of them in one image, so it can choose before importing. Videos are linked where they are, not copied. When a film is ready the agent hands you a link that opens it in the Studio, in your browser, to watch it, comment on it and change it by hand. Rendered frames come back as images, so the agent sees what it made. Pass `--project <folder>` to start on a project folder (one with `moga.json`). `@latest` makes npx check npm for the newest MOGA each time it starts, instead of reusing the copy it cached the first time.

## What it needs once

`npx -y moga-studio doctor` checks all of it, draws one small frame to see that the engine works, and prints the command for anything missing. Agents call the same check as the `doctor` tool, and `moga serve` shows it on the Studio's start screen.

- **Node.js 24.22 or newer.** DeepSeek Harness's desktop app brings its own.
- **A graphics driver**, or on Linux without a GPU (a server, a container) Mesa's, which draws on the processor: `sudo apt install mesa-vulkan-drivers libfontconfig1`. MOGA draws with its own engine, which npm installs for your platform as an optional package: macOS (Apple silicon and Intel), Windows x64 and Linux x64 (Ubuntu 24.04, Debian 13 or newer). On another platform, use the [Docker image](https://github.com/humanharness/moga#use-it-from-deepseek-harness-claude-code-or-codex) or build the engine from source.
- **ffmpeg** on your `PATH`, to encode MP4s, read video footage and compare against references: `brew install ffmpeg` (macOS), `sudo apt install ffmpeg` (Debian, Ubuntu) or `winget install ffmpeg` (Windows).

A composition with `<Html>` layers also needs Chromium, 140 to 440 MB, which MOGA downloads the first time it draws one.

## The command line

The same operations run from a shell:

```bash
npx -y moga-studio help                        # every operation
npx -y moga-studio doctor                      # what is missing here, and how to install it
npx -y moga-studio new-project --name teaser   # a project to start from
npx -y moga-studio lint teaser                 # scene lint: data and render rules, light and dark
npx -y moga-studio still teaser 4.4
npx -y moga-studio render teaser               # MP4
npx -y moga-studio serve                       # the browser Studio at http://127.0.0.1:8790/
```

One `moga serve` runs on a computer: a second one, or the desktop app, uses the one that runs already. It prints the address to open, which has a key in it: other users of the computer cannot open your projects without it. If port 8790 is taken it listens on another.

`npm install -g moga-studio` gives you a `moga` command instead of `npx -y moga-studio` (`npm update -g moga-studio` keeps it current).

## License

MIT
