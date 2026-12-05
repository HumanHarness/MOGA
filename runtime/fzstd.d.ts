// Types of runtime/fzstd.js (fzstd 0.1.1, MIT): only what the stage uses.
/** Decompresses Zstandard data (one or more frames); `buf` is where to put it when its size is known. */
export declare function decompress(dat: Uint8Array, buf?: Uint8Array): Uint8Array;
