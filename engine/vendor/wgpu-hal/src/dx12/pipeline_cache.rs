//! The contents of a [`PipelineCache`](super::PipelineCache): compiled shaders by the HLSL they
//! were compiled from, so that a later run of the application does not compile them again.
//!
//! The driver keeps what it makes from bytecode itself. What nothing else keeps is the bytecode.

use alloc::{string::String, sync::Arc, vec::Vec};

use hashbrown::HashMap;

/// What a shader is compiled from, apart from what the validation key covers
/// (the compiler and its flags).
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub(super) struct Key {
    pub source: String,
    pub entry_point: String,
    /// The stage and shader model, such as `ps_6_0`.
    pub target: String,
}

/// The layout [`write`] gives the data. Part of the validation key.
pub(super) const FORMAT: u8 = 1;

/// Every entry as four byte strings (source, entry point, target, bytecode), each after its
/// length as a little-endian `u32`.
pub(super) fn write(entries: &HashMap<Key, Arc<[u8]>>) -> Vec<u8> {
    let mut data = Vec::new();
    for (key, bytecode) in entries {
        let parts = [
            key.source.as_bytes(),
            key.entry_point.as_bytes(),
            key.target.as_bytes(),
            bytecode,
        ];
        // No compiler takes a source this long.
        if parts.iter().any(|part| u32::try_from(part.len()).is_err()) {
            continue;
        }
        for part in parts {
            data.extend_from_slice(&(part.len() as u32).to_le_bytes());
            data.extend_from_slice(part);
        }
    }
    data
}

/// The entries of data [`write`] made, or `None` if it is not whole.
pub(super) fn read(mut data: &[u8]) -> Option<HashMap<Key, Arc<[u8]>>> {
    fn part<'a>(data: &mut &'a [u8]) -> Option<&'a [u8]> {
        let (len, rest) = data.split_first_chunk::<4>()?;
        let (part, rest) = rest.split_at_checked(u32::from_le_bytes(*len) as usize)?;
        *data = rest;
        Some(part)
    }
    fn text(data: &mut &[u8]) -> Option<String> {
        core::str::from_utf8(part(data)?).ok().map(String::from)
    }

    let mut entries = HashMap::new();
    while !data.is_empty() {
        let key = Key {
            source: text(&mut data)?,
            entry_point: text(&mut data)?,
            target: text(&mut data)?,
        };
        entries.insert(key, Arc::from(part(&mut data)?));
    }
    Some(entries)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entries() -> HashMap<Key, Arc<[u8]>> {
        ["ps_6_0", "vs_6_0"]
            .into_iter()
            .map(|target| {
                let key = Key {
                    source: String::from("float4 main() { return 0; } // é"),
                    entry_point: String::from("main"),
                    target: String::from(target),
                };
                (key, Arc::from(target.as_bytes()))
            })
            .collect()
    }

    #[test]
    fn entries_come_back_as_written() {
        assert_eq!(read(&write(&entries())), Some(entries()));
        assert_eq!(read(&[]), Some(HashMap::new()));
    }

    #[test]
    fn data_cut_short_is_refused_or_holds_whole_entries() {
        let data = write(&entries());
        for len in 0..data.len() {
            if let Some(read) = read(&data[..len]) {
                assert!(read.iter().all(|(k, v)| entries().get(k) == Some(v)));
            }
        }
    }
}
