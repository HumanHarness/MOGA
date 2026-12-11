# Setting up a device

Every computer that builds MOGA (each person's laptop, the Mac mini, any build host) runs the same two tools as CI, and keeps them current:

| Tool                                                | Why                                                                                                                                                           | On a device                                                      | In CI                                                                                                                            |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| [NSH](https://nsh.dev), always the latest release   | builds and tests the Studio (`pnpm studio`, `studio:web`, `ui:check`) and its native code                                                                     | installed globally in `~/.nsh`, `nsh` linked into `~/.local/bin` | [`native-shell/setup-nsh`](https://github.com/native-shell/setup-nsh), version `stable` (the latest release), cached per version |
| [huacnlee/cargo](https://huacnlee.github.io/cargo/) | a Cargo that keeps Rust build output small on its own: dependencies built once and shared by every project and worktree, old build units cleaned after builds | installed over `~/.cargo/bin/cargo`                              | not used: CI builds no Rust                                                                                                      |

## Once per device

```sh
scripts/dev-tools.sh
```

It installs NSH (`curl -fsSL https://nsh.dev/install.sh | sh`) and huacnlee/cargo (`curl -fsSL https://huacnlee.github.io/cargo/install.sh | sh`) where they are missing, and updates them where they are behind. Rust itself comes from [rustup](https://rustup.rs) first. Make sure `~/.local/bin` is on `PATH`.

On Windows, in PowerShell: `irm https://huacnlee.github.io/cargo/install.ps1 | iex` for Cargo, and NSH's Windows installer from [nsh.dev](https://nsh.dev).

## Staying on the latest

- **NSH**: when a release comes out, run `scripts/dev-tools.sh` again (or `nsh upgrade`). `scripts/dev-tools.sh --check` says what is behind and exits 1 if anything is. CI picks up the release on its next run by itself.
- **nsh-core**: the Studio's native code (`studio/ext/moga-native`) depends on the `nsh-core` crate of the same release. Dependabot checks it daily and opens the bump; by hand, raise `nsh-core` in its `Cargo.toml` and run `cargo update -p nsh-core` there.
- **Cargo**: huacnlee/cargo updates itself in the background at most once a day; `cargo self-update` updates now.

## What changes with huacnlee/cargo

- Build output goes to `~/.cargo/targets/<project>-<hash>/`; binaries still appear in `./target`. `CARGO_TARGET_DIR`, `--target-dir` and `build.target-dir` are ignored with a warning, so do not set them.
- Registry and git dependencies are built once in `~/.cargo/targets/shared-deps/` and reused by every project, so a new worktree of MOGA (one per agent) builds only its own crates.
- Each project keeps to twice its largest build of the last day; nothing needs `cargo clean`.
- Dev builds carry line tables for your crates and no debug info for dependencies. Start a debugger from the crate's root.
- `cargo +nightly` and `rust-toolchain.toml` keep working (rustup's proxy stays as `cargo.rustup`); `curl -fsSL https://huacnlee.github.io/cargo/install.sh | sh -s -- --uninstall` puts the stock Cargo back.
