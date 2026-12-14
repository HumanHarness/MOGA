//! The clock seam (docs/decisions/web.md, section 9): the engine's monotonic clock. `std::time::Instant` natively;
//! on the web, where std's panics, `performance.now()` through `web-time`. Everything that times or waits takes
//! [`Instant`] from here.

#[cfg(not(target_arch = "wasm32"))]
pub use std::time::Instant;
#[cfg(target_arch = "wasm32")]
pub use web_time::Instant;
