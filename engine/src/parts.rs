//! Films a test writes in one text, whose `<Part>`s are files of their own.
#[path = "../format/src/format/testing.rs"]
mod testing;

pub fn compile(source: &str) -> crate::format::Output {
    testing::through(source, crate::format::compile_files)
}
