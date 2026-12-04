# motioncn

Motion components your agent can install: animated titles, transitions, charts, callouts and backgrounds as plain web
code that plays the same in a page, React, Remotion and HyperFrames. Free, no account. Browse them at
[motioncn.dev](https://motioncn.dev).

```sh
npx @motioncn/cli add moga/launch/name-reveal [--react | --remotion]
```

Installed (`npm i -g @motioncn/cli`), the command is `motioncn`:

```sh
motioncn search title          # find components
motioncn show moga/launch/name-reveal
motioncn add moga/launch/name-reveal [--react | --remotion]
motioncn tokens --format css   # the design tokens they are drawn in (css, tailwind, json)
```

`add` writes a component's source and the player into your components folder (`components.json`'s alias when there is
one). Every component is also a shadcn registry item (`npx shadcn@latest add https://motioncn.dev/r/<name>.json`), and
agents can use the MCP server at `https://motioncn.dev/mcp`.
