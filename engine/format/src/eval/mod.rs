//! The value of anything at time `t`: MOGA's time evaluation in Rust, the same on the desktop, in the browser (Wasm)
//! and on phones, where the preview runs in the app's own process. What the TypeScript core (`core/`) works out per
//! frame moves here, one part at a time, each checked against the TypeScript's numbers
//! (`engine/eval-golden.ts` writes them, the tests read them back).
//!
//! - [`ease`]: springs, CSS cubic beziers, the named curves
//! - [`keys`]: a keyframed number at `t` (hold, linear, smooth, bezier; handles; the presets)
//! - [`path`]: a position along a motion path, its timing kept apart from its curve
//! - [`outline_keys`]: a keyframed outline (`<Path d>`), each anchor and handle moving from key to key
//! - [`expr`]: what an expression reads of time: `loopOut`, `loopIn`, `valueAt`, `ease(name, s)`
//! - [`tokens`]: colour tokens (`"{md.sys.color.primary}"`) in a composition's scheme, light or dark
//! - [`own_tokens`]: MOGA's video tokens and a project's own

pub mod ease;
pub mod expr;
pub mod keys;
pub mod outline_keys;
#[cfg(feature = "compile")]
pub mod own_tokens;
pub mod path;
pub mod tokens;

mod m3e_colors;
mod m3e_numbers;

#[cfg(test)]
mod golden;
