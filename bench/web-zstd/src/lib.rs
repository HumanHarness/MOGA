// Bench exports: decode a zstd frame into a fixed output buffer, with zstd (C via clang) or ruzstd (pure Rust); hash with xxh3.
static mut INP: Vec<u8> = Vec::new();
static mut OUT: Vec<u8> = Vec::new();
#[unsafe(no_mangle)] pub extern "C" fn alloc_in(n: usize) -> *mut u8 { unsafe { INP = vec![0; n]; (*(&raw mut INP)).as_mut_ptr() } }
#[unsafe(no_mangle)] pub extern "C" fn alloc_out(n: usize) -> *mut u8 { unsafe { OUT = vec![0; n]; (*(&raw mut OUT)).as_mut_ptr() } }
#[unsafe(no_mangle)] pub extern "C" fn dec_c() -> usize { unsafe { zstd::bulk::decompress_to_buffer(&*(&raw const INP), &mut *(&raw mut OUT)).unwrap_or(0) } }
#[unsafe(no_mangle)] pub extern "C" fn dec_rs() -> usize { unsafe {
  let mut d = ruzstd::decoding::FrameDecoder::new();
  d.decode_all(&*(&raw const INP), &mut *(&raw mut OUT)).unwrap_or(0) } }
#[unsafe(no_mangle)] pub extern "C" fn hash() -> u64 { unsafe { xxhash_rust::xxh3::xxh3_64(&*(&raw const OUT)) } }
