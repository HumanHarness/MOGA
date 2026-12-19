# Setting up a device

Every computer that builds MOGA (each person's laptop, the Mac mini, any build host) runs the same two tools as CI, and keeps them current:

| Tool                                                                                                                                                    | Why                                                                                                                                                           | On a device                                                                                                            | In CI                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| [NSH](https://nsh.dev) from the project's fork ([HumanHarness/nsh](https://github.com/HumanHarness/nsh)), at the revision `studio/ext/moga-native` pins | builds and tests the Studio (`pnpm studio`, `studio:web`, `ui:check`) and its native code                                                                     | built from source by `node scripts/setup-nsh.ts --link` in `~/.cache/moga-nsh/<rev>`, `nsh` linked into `~/.local/bin` | `node scripts/setup-nsh.ts`, the build cached per revision |
| [huacnlee/cargo](https://huacnlee.github.io/cargo/)                                                                                                     | a Cargo that keeps Rust build output small on its own: dependencies built once and shared by every project and worktree, old build units cleaned after builds | installed over `~/.cargo/bin/cargo`                                                                                    | not used                                                   |

## Once per device

```sh
scripts/dev-tools.sh
```

It builds NSH at the pinned revision (`node scripts/setup-nsh.ts --link`) and installs huacnlee/cargo (`curl -fsSL https://huacnlee.github.io/cargo/install.sh | sh`) where they are missing, and updates them where they are behind. Rust itself comes from [rustup](https://rustup.rs) first. Make sure `~/.local/bin` is on `PATH`.

It also installs `wasm-bindgen-cli` at the version `engine/Cargo.lock` names: `pnpm install` builds the TSX format's Wasm (`engine/format/dist`, `scripts/format-wasm.ts`) with it and Rust, since Git does not carry that generated file.

On Windows, in PowerShell: `irm https://huacnlee.github.io/cargo/install.ps1 | iex` for Cargo, `cargo install wasm-bindgen-cli --version <engine/Cargo.lock's> --locked`, then `node scripts/setup-nsh.ts --link`, and put `%USERPROFILE%\.cache\moga-nsh\current` on `PATH` before any other `nsh` (once: a moved pin only needs the command again).

## Staying on the latest

- **NSH**: MOGA follows the fork's `main` at one pinned revision: the `rev` in `studio/ext/moga-native/Cargo.toml`'s `[patch.crates-io]`, the one place it is written. moga-native asks for NSH's crates by version, as an nshm does; a `nsh` CLI built from a checkout sends them to that checkout, so `scripts/setup-nsh.ts` builds the CLI from that same `rev` and the Studio's hosts and moga-native share one core. To move it, change the `rev` (every NSH crate there), run `cargo update` in `studio/ext/moga-native`, then `scripts/dev-tools.sh` on each device; CI builds the new revision on its next run. Once the move is merged, each device follows it by itself: the Git hooks `post-merge` and `post-checkout` (`.githooks/nsh-pin`) run `node scripts/setup-nsh.ts --link --if-stale` in the background when a pull or a branch switch brings a pin that is not built and linked there (its output in `~/.cache/moga-nsh/setup.log`; `MOGA_NSH_HOOK=off` skips it). `scripts/dev-tools.sh --check` says what is behind and exits 1 if anything is.
- **Cargo**: huacnlee/cargo updates itself in the background at most once a day; `cargo self-update` updates now.

## What changes with huacnlee/cargo

- Build output goes to `~/.cargo/targets/<project>-<hash>/`; binaries still appear in `./target`. `CARGO_TARGET_DIR`, `--target-dir` and `build.target-dir` are ignored with a warning, so do not set them.
- Registry and git dependencies are built once in `~/.cargo/targets/shared-deps/` and reused by every project, so a new worktree of MOGA (one per agent) builds only its own crates.
- Each project keeps to twice its largest build of the last day; nothing needs `cargo clean`.
- Dev builds carry line tables for your crates and no debug info for dependencies. Start a debugger from the crate's root.
- `cargo +nightly` and `rust-toolchain.toml` keep working (rustup's proxy stays as `cargo.rustup`); `curl -fsSL https://huacnlee.github.io/cargo/install.sh | sh -s -- --uninstall` puts the stock Cargo back.
