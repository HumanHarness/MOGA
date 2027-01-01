//! Video decoded by Media Foundation (Windows): the system's own decoders in the app's own process, on the GPU's video
//! engine where it takes the clip. A source reader per clip puts out NV12, or RGB32 (BGRA) converted by the video
//! processor it brings along.
//!
//! The reader is handed a DXGI device manager over one D3D11 device the process shares ([`gpu`]), so the decoder runs
//! on the GPU (DXVA) and puts out NV12 in D3D11 textures. A renderer on the same GPU, Vulkan or D3D12, takes them
//! where they lie: each frame is split there into a Y′ and a CbCr texture shared with it ([`Shared`],
//! `crate::windows_surface`). Otherwise they are copied back into memory ([`Clip::map_texture`]).
//! A clip the GPU does not take (a size or profile past its decoder) decodes in software, as does one whose decoder
//! fails on it, and one that comes out as RGB32.
//!
//! A clip tagged as anything but sRGB / BT.709 SDR (HDR, wide gamut, linear), or stored in more than 8 bits, is read
//! by a reader with no video processor as the decoder's own P010 (else NV12), on the GPU by the same rules, and handed
//! over as those planes (`Layout::Yuv`, or `Layout::Nv12`), turned into RGB on the GPU as NV12 is, its values still
//! in its own encoding, with its tags on the picture for the renderer to convert (crate::colour): what the ffmpeg
//! backend gives for such a clip. Turning them into 16-bit RGBA here instead cost 5 to 10 times the frame time of an
//! sRGB clip on BEAR-PC (#1526), and 8 bytes a pixel to upload instead of 3.
//!
//! Frame times come from the clip's samples, read once by a second reader that does not decode, so the frame behind
//! each still is chosen by the same rule as on every other platform (`super::still_frames`). After a seek the reader
//! puts out frames from the key frame before; each is placed by its time and skipped until the one asked for.
//!
//! A codec Windows has no decoder for (HEVC without Microsoft's extension, ProRes) is decoded by ffmpeg instead.

use super::pace::{Lately, Pace, QUEUED};
use super::places::{Place, Places, Start};
use super::{
    Backend, Decoder, Error, Layout, Picture, Pool, Timing, Way, YuvMatrix, err, timing_of,
};
use crate::clock::Instant;
use crate::colour::{Primaries, Source, Transfer};
use std::collections::{BTreeMap, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::OnceLock;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use windows::Win32::Foundation::HMODULE;
use windows::Win32::Foundation::{CloseHandle, HANDLE};
use windows::Win32::Graphics::Direct3D::D3D_DRIVER_TYPE_HARDWARE;
use windows::Win32::Graphics::Direct3D::Fxc::D3DCompile;
use windows::Win32::Graphics::Direct3D::{
    D3D_SRV_DIMENSION_TEXTURE2D as D3D11_SRV_DIMENSION_TEXTURE2D, ID3DBlob,
};
use windows::Win32::Graphics::Direct3D11::{
    D3D11_BIND_DECODER, D3D11_BIND_SHADER_RESOURCE, D3D11_BIND_UNORDERED_ACCESS, D3D11_BOX,
    D3D11_CPU_ACCESS_READ, D3D11_CREATE_DEVICE_BGRA_SUPPORT, D3D11_CREATE_DEVICE_VIDEO_SUPPORT,
    D3D11_FENCE_FLAG_NONE, D3D11_MAP_FLAG_DO_NOT_WAIT, D3D11_MAP_READ, D3D11_MAPPED_SUBRESOURCE,
    D3D11_RESOURCE_MISC_SHARED, D3D11_RESOURCE_MISC_SHARED_NTHANDLE, D3D11_SDK_VERSION,
    D3D11_SHADER_RESOURCE_VIEW_DESC, D3D11_SHADER_RESOURCE_VIEW_DESC_0, D3D11_TEX2D_SRV,
    D3D11_TEX2D_UAV, D3D11_TEXTURE2D_DESC, D3D11_UAV_DIMENSION_TEXTURE2D,
    D3D11_UNORDERED_ACCESS_VIEW_DESC, D3D11_UNORDERED_ACCESS_VIEW_DESC_0, D3D11_USAGE_DEFAULT,
    D3D11_USAGE_STAGING, D3D11CreateDevice, ID3D11ComputeShader, ID3D11Device, ID3D11Device5,
    ID3D11DeviceContext, ID3D11DeviceContext4, ID3D11Fence, ID3D11Multithread,
    ID3D11ShaderResourceView, ID3D11Texture2D, ID3D11UnorderedAccessView,
};
use windows::Win32::Graphics::Dxgi::Common::{
    DXGI_FORMAT, DXGI_FORMAT_NV12, DXGI_FORMAT_P010, DXGI_FORMAT_R8_UNORM, DXGI_FORMAT_R8G8_UNORM,
    DXGI_FORMAT_R16_UNORM, DXGI_FORMAT_R16G16_UNORM, DXGI_SAMPLE_DESC,
};
use windows::Win32::Graphics::Dxgi::{
    DXGI_ERROR_WAS_STILL_DRAWING, DXGI_SHARED_RESOURCE_READ, DXGI_SHARED_RESOURCE_WRITE,
    IDXGIAdapter3, IDXGIDevice, IDXGIDevice3, IDXGIResource1,
};
use windows::Win32::Media::MediaFoundation::{
    CODECAPI_AVDecNumWorkerThreads, ICodecAPI, IMF2DBuffer, IMF2DBuffer2, IMFAttributes,
    IMFDXGIBuffer, IMFDXGIDeviceManager, IMFMediaBuffer, IMFMediaType, IMFSample, IMFSourceReader,
    IMFTransform, MF_E_INVALID_POSITION, MF_E_TOPO_CODEC_NOT_FOUND, MF_MT_FRAME_SIZE,
    MF_MT_MAJOR_TYPE, MF_MT_MAX_LUMINANCE_LEVEL, MF_MT_MAX_MASTERING_LUMINANCE,
    MF_MT_MINIMUM_DISPLAY_APERTURE, MF_MT_SUBTYPE, MF_MT_TRANSFER_FUNCTION,
    MF_MT_VIDEO_NOMINAL_RANGE, MF_MT_VIDEO_PRIMARIES, MF_MT_VIDEO_PROFILE, MF_MT_VIDEO_ROTATION,
    MF_MT_YUV_MATRIX, MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, MF_SOURCE_READER_D3D_MANAGER,
    MF_SOURCE_READER_ENABLE_ADVANCED_VIDEO_PROCESSING, MF_SOURCE_READER_FIRST_VIDEO_STREAM,
    MF_SOURCE_READERF_CURRENTMEDIATYPECHANGED, MF_SOURCE_READERF_ENDOFSTREAM, MF_VERSION,
    MF2DBuffer_LockFlags_Read, MFCreateAttributes, MFCreateDXGIDeviceManager, MFCreateMediaType,
    MFCreateSourceReaderFromURL, MFMediaType_Video, MFSTARTUP_FULL, MFSampleExtension_CleanPoint,
    MFStartup, MFVideoFormat_HEVC, MFVideoFormat_NV12, MFVideoFormat_P010, MFVideoFormat_RGB32,
};
use windows::Win32::System::Com::StructuredStorage::PROPVARIANT;
use windows::Win32::System::Com::{COINIT_MULTITHREADED, CoInitializeEx};
use windows::Win32::System::Performance::{
    PDH_FMT_COUNTERVALUE_ITEM_W, PDH_FMT_DOUBLE, PDH_HCOUNTER, PDH_HQUERY, PDH_MORE_DATA,
    PdhAddEnglishCounterW, PdhCollectQueryData, PdhGetFormattedCounterArrayW, PdhOpenQueryW,
};
use windows::Win32::System::Threading::{CreateEventW, INFINITE, WaitForSingleObject};
use windows::Win32::System::Variant::VARIANT;
use windows::core::{GUID, HSTRING, Interface, PCWSTR, w};

/// Frames this far ahead of the last one are reached by decoding forward; farther, by seeking.
const AHEAD: usize = 48;
/// Nearer ones too, where a key frame between lets the reader leave out this many frames. A seek costs about 13 ms to its first
/// frame, and a 4K HEVC 10-bit frame about 6 ms to decode (an RTX 3090).
const LEAVES_OUT: usize = 8;
/// Media Foundation counts time in 100 ns.
const TICKS: f64 = 1e7;
const STREAM: u32 = MF_SOURCE_READER_FIRST_VIDEO_STREAM.0 as u32;
/// Frames a clip on the GPU keeps in video memory: the decoder's own and the shared ones it hands over (a dozen: 150 MB
/// at 4K), what its place stands for against the adapter's budget ([`super::places`]).
const KEPT: u64 = 12;

/// What reads of clips of a size took lately ([`Pace::ends`]).
static LATELY: Mutex<BTreeMap<(u32, u32), Lately>> = Mutex::new(BTreeMap::new());

pub struct MediaFoundation;

/// COM on this thread and Media Foundation in this process, once.
pub(crate) fn start() -> Result<(), Error> {
    // a thread already in COM (in another mode) is fine: Media Foundation's objects are free-threaded
    let _ = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
    static STARTED: OnceLock<Result<(), String>> = OnceLock::new();
    STARTED
        .get_or_init(|| unsafe { MFStartup(MF_VERSION, MFSTARTUP_FULL) }.map_err(|e| e.to_string()))
        .clone()
        .map_err(|e| err(format!("Media Foundation: {e}")))
}

/// Starts Media Foundation and sets up the GPU ([`gpu`]) on a thread of their own, once: the D3D11 device takes about
/// 190 ms to make on BEAR-PC, which the first clip opened would otherwise wait for. Called as the backend is made,
/// while a player or an export is still setting up.
pub(crate) fn warm() {
    static WARM: std::sync::Once = std::sync::Once::new();
    WARM.call_once(|| {
        let _ = std::thread::Builder::new()
            .name("moga-mf-warm".into())
            .spawn(|| {
                if start().is_ok() {
                    gpu();
                }
            });
    });
}

fn mf(e: windows::core::Error) -> Error {
    err(format!("Media Foundation: {e}"))
}

/// Media Foundation reads `\\?\D:\…` (what `canonicalize` gives on Windows) as a network path: the plain one.
pub(crate) fn plain(path: &Path) -> PathBuf {
    let s = path.to_string_lossy();
    if let Some(unc) = s.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{unc}").into()
    } else if let Some(p) = s.strip_prefix(r"\\?\") {
        p.into()
    } else {
        path.to_path_buf()
    }
}

/// The GPU clips decode on: a D3D11 device with video support behind a DXGI device manager, made once and shared by
/// every clip.
struct Gpu {
    /// held by the manager too
    device: ID3D11Device,
    manager: IMFDXGIDeviceManager,
}
// the device is multithread protected, and the manager is made to be shared between threads
unsafe impl Send for Gpu {}
unsafe impl Sync for Gpu {}

static GPU: OnceLock<Option<Gpu>> = OnceLock::new();

/// Frees what closed clips held on the decoders' device, on a thread of its own. D3D11 puts off destroying what was let
/// go of until its context is next flushed, which decoding does; a preview at rest decodes nothing, and kept hundreds of
/// megabytes of a closed 4K clip's frames. The driver then keeps memory of its own for the next clip, until the device
/// is trimmed: 350 MB private and 180 MB of video memory after one 4K clip on BEAR-PC (#2402). That takes 17 to 40 ms
/// there, which the drawing thread, that calls this, does not wait for.
pub fn free_closed() {
    if GPU.get().is_some_and(Option::is_some) {
        // with no thread to be had, it is freed with the next clip that closes
        let _ = crate::parallel::spawn("moga-trim".into(), free_closed_now);
    }
}

/// [`free_closed`], done when this returns: an export short of memory opens the next clip in what this one held.
pub fn free_closed_now() {
    let Some(Some(gpu)) = GPU.get() else { return };
    let Ok(context) = (unsafe { gpu.device.GetImmediateContext() }) else {
        return;
    };
    if let Ok(_held) = Held::new(&gpu.device) {
        // SAFETY: this thread holds the device, so no decoder is between two calls on the context. A trim asks for
        // its state to be cleared first; each frame split sets all it uses (`Split::run`)
        unsafe {
            context.ClearState();
            context.Flush();
        }
    }
    if let Ok(device) = gpu.device.cast::<IDXGIDevice3>() {
        // SAFETY: the device is free-threaded, and lives as long as the process
        unsafe { device.Trim() };
    }
}

/// The process's GPU, set up on first use; None with no hardware device (a remote session, a VM without one) or with
/// `MOGA_HWDEC=off` (or `none`, `0`), which decodes in software only, as on Linux.
fn gpu() -> Option<&'static Gpu> {
    GPU.get_or_init(|| {
        let off = std::env::var("MOGA_HWDEC")
            .is_ok_and(|v| matches!(v.to_ascii_lowercase().as_str(), "off" | "none" | "0" | "no"));
        if off {
            return None;
        }
        unsafe {
            let mut device = None::<ID3D11Device>;
            D3D11CreateDevice(
                None,
                D3D_DRIVER_TYPE_HARDWARE,
                HMODULE::default(),
                D3D11_CREATE_DEVICE_VIDEO_SUPPORT | D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                None,
                D3D11_SDK_VERSION,
                Some(&mut device),
                None,
                None,
            )
            .ok()?;
            let device = device?;
            // the decoders of several clips, each on its own thread, and their copies back share the one context
            let _ = device
                .cast::<ID3D11Multithread>()
                .ok()?
                .SetMultithreadProtected(true);
            let (mut token, mut manager) = (0u32, None::<IMFDXGIDeviceManager>);
            MFCreateDXGIDeviceManager(&mut token, &mut manager).ok()?;
            let manager = manager?;
            manager.ResetDevice(&device, token).ok()?;
            if let Some(luid) = adapter_luid(&device) {
                let _ = std::thread::Builder::new()
                    .name("moga-decoder-busy".into())
                    .spawn(move || sample_decoder(luid));
            }
            Some(Gpu { device, manager })
        }
    })
    .as_ref()
}

/// Whether a frame decoded on the GPU is handed to the renderer where it lies ([`Shared`]): set by the renderer once it
/// knows it can sample this device's textures ([`allow_sharing`]); until then, and with `MOGA_ZERO_COPY=off`, frames
/// are copied back into memory as before.
static SHARING: AtomicBool = AtomicBool::new(false);
/// As [`SHARING`], for 10-bit frames, whose planes the renderer reads as 16-bit textures.
static SHARING_WIDE: AtomicBool = AtomicBool::new(false);

/// The LUID of the GPU clips decode on (its DXGI adapter's): a renderer on another GPU cannot open its textures.
pub fn decoder_luid() -> Option<i64> {
    let (low, high) = adapter_luid(&gpu()?.device)?;
    Some((i64::from(high) << 32) | i64::from(low))
}

/// The decoders' D3D11 device and its DXGI device manager: an export on the same GPU hands its frames to Media
/// Foundation's encoder there (`crate::encode::d3d11`). None as [`gpu`] is.
pub(crate) fn device() -> Option<(ID3D11Device, IMFDXGIDeviceManager)> {
    gpu().map(|g| (g.device.clone(), g.manager.clone()))
}

/// A device's adapter's LUID, low part and high part.
fn adapter_luid(device: &ID3D11Device) -> Option<(u32, i32)> {
    unsafe {
        let desc = device
            .cast::<IDXGIDevice>()
            .ok()?
            .GetAdapter()
            .ok()?
            .GetDesc()
            .ok()?;
        Some((desc.AdapterLuid.LowPart, desc.AdapterLuid.HighPart))
    }
}

/// Lets clips hand their frames over on the GPU: called by a renderer whose device is on the decoders' GPU and opens
/// shared planes (`crate::windows_surface`), 16-bit ones too when `wide`.
pub fn allow_sharing(wide: bool) {
    let off = std::env::var("MOGA_ZERO_COPY")
        .is_ok_and(|v| matches!(v.to_ascii_lowercase().as_str(), "off" | "none" | "0" | "no"));
    SHARING.store(!off, Ordering::Release);
    SHARING_WIDE.store(!off && wide, Ordering::Release);
}

/// The fence the decoders' device signals once a frame is split into a [`Shared`] one. A clip's thread waits for its
/// split blocked on an event the fence sets ([`Clip::share`]), where it polled an event query in a loop before (#1633).
/// The wait itself stays: the frame is handed over only once it is written, so a frame not done yet is not yet "ready"
/// to the reader and the renderer never waits for it (a renderer queue waiting on the fence on the GPU instead held
/// every present behind the decoders and played six 4K clips at 37 fps against 113, #1633).
struct Fence {
    fence: ID3D11Fence,
    /// the value last signalled; raised only while the device is held, so the context signals them in order
    last: AtomicU64,
}

// the fence is on the multithread-protected device
unsafe impl Send for Fence {}
unsafe impl Sync for Fence {}

impl Fence {
    /// Has the GPU count on once it has done what `context` was given so far, and starts it. What it counts to.
    ///
    /// # Safety
    /// The caller holds the device ([`Held`]) that `context` is of.
    unsafe fn signal(&self, context: &ID3D11DeviceContext) -> Result<u64, Error> {
        let signal = context.cast::<ID3D11DeviceContext4>().map_err(mf)?;
        let value = self.last.fetch_add(1, Ordering::AcqRel) + 1;
        // SAFETY: the fence is of the same device, which nobody else gives work meanwhile
        unsafe {
            signal.Signal(&self.fence, value).map_err(mf)?;
            context.Flush();
        }
        Ok(value)
    }
}

/// The decoders' device's [`Fence`], made once; None with no hardware device or one without fences (`ID3D11Device5`,
/// Windows 10 1703).
fn decoder_fence() -> Option<&'static Fence> {
    static FENCE: OnceLock<Option<Fence>> = OnceLock::new();
    FENCE
        .get_or_init(|| {
            let g = gpu()?;
            unsafe {
                let mut fence = None::<ID3D11Fence>;
                g.device
                    .cast::<ID3D11Device5>()
                    .ok()?
                    .CreateFence(0, D3D11_FENCE_FLAG_NONE, &mut fence)
                    .ok()?;
                Some(Fence {
                    fence: fence?,
                    last: AtomicU64::new(0),
                })
            }
        })
        .as_ref()
}

/// A decoded frame left on the GPU: its two planes, Y′ (R8, or R16 for 10 bits; the frame's size) and CbCr (R8G8 or
/// R16G16, half its size), in
/// textures of their own that the decoder's frame was split into on the GPU ([`Split`]), each shared through an NT
/// handle with the renderer's device (Vulkan or D3D12), which opens them once and samples them
/// (`crate::windows_surface`). The clips share them ([`FRAMES`]): one no picture holds any more is used again.
///
/// The planes are shared as two plain textures, not as one NV12 texture: Vulkan's import of a D3D11 NV12 texture
/// (`VK_KHR_external_memory_win32`) makes a two-plane image of the driver's own layout and binds D3D11's memory to it,
/// and on BEAR-PC's RTX 3090 a 640×360 frame came out in shifted blocks with its bottom third green, a 4K one blank,
/// and multi-clip playback lost the device (#1403). A one-plane texture has one layout on both sides.
pub struct Shared {
    /// unique in the process: what the renderer keeps its opened textures by
    pub key: u64,
    /// the frame's size, even: the luma plane's
    pub width: u32,
    pub height: u32,
    /// Y′, then CbCr
    pub planes: [Plane; 2],
    depth: Depth,
}

/// Every clip's frames, used again by the next of their size. As many are in use as pictures hold at once (12 or 13 for a
/// 4K clip on BEAR-PC), which the readers' read-ahead budget bounds (`super::Media`): the frames read ahead, those pinned
/// for a cut and those drawn. A fixed ring of 8 a clip left half of one 4K clip's frames copied back, and keeping only
/// two free made and imported some 17 frames a second again for six clips (#1587).
static FRAMES: super::reuse::Reuse<Shared> = super::reuse::Reuse::new();
/// The same for 10-bit clips' frames ([`Depth::Ten`]), of twice the bytes.
static WIDE_FRAMES: super::reuse::Reuse<Shared> = super::reuse::Reuse::new();

/// Lets go of the frames no picture holds: a preview rests, and may not decode again.
pub fn free_frames() {
    FRAMES.free();
    WIDE_FRAMES.free();
}

/// What a decoder puts a 4:2:0 frame out as: NV12, or P010 with its 10 bits in the top of 16.
#[derive(Clone, Copy, PartialEq)]
enum Depth {
    Eight,
    Ten,
}

impl Depth {
    fn of(frame: DXGI_FORMAT) -> Option<Self> {
        match frame {
            DXGI_FORMAT_NV12 => Some(Self::Eight),
            DXGI_FORMAT_P010 => Some(Self::Ten),
            _ => None,
        }
    }

    fn frame(self) -> DXGI_FORMAT {
        match self {
            Self::Eight => DXGI_FORMAT_NV12,
            Self::Ten => DXGI_FORMAT_P010,
        }
    }

    /// Its Y′ plane's format, then its CbCr one's.
    fn planes(self) -> [DXGI_FORMAT; 2] {
        match self {
            Self::Eight => [DXGI_FORMAT_R8_UNORM, DXGI_FORMAT_R8G8_UNORM],
            Self::Ten => [DXGI_FORMAT_R16_UNORM, DXGI_FORMAT_R16G16_UNORM],
        }
    }

    /// Bytes a sample.
    fn bytes(self) -> usize {
        match self {
            Self::Eight => 1,
            Self::Ten => 2,
        }
    }
}

/// One plane of a [`Shared`] frame.
pub struct Plane {
    pub handle: HANDLE,
    pub format: DXGI_FORMAT,
    pub width: u32,
    pub height: u32,
    texture: ID3D11Texture2D,
}

// the textures are on the multithread-protected device, and the handles are only read
unsafe impl Send for Shared {}
unsafe impl Sync for Shared {}

impl Drop for Plane {
    fn drop(&mut self) {
        unsafe {
            let _ = CloseHandle(self.handle);
        }
    }
}

/// A texture of the decoders' device: `bind` as it is used, shared through an NT handle when `shared`.
pub(crate) fn texture(
    device: &ID3D11Device,
    (width, height): (u32, u32),
    format: DXGI_FORMAT,
    bind: u32,
    shared: bool,
) -> Result<ID3D11Texture2D, Error> {
    let d = D3D11_TEXTURE2D_DESC {
        Width: width,
        Height: height,
        MipLevels: 1,
        ArraySize: 1,
        Format: format,
        SampleDesc: DXGI_SAMPLE_DESC {
            Count: 1,
            Quality: 0,
        },
        Usage: D3D11_USAGE_DEFAULT,
        BindFlags: bind,
        CPUAccessFlags: 0,
        MiscFlags: if shared {
            (D3D11_RESOURCE_MISC_SHARED.0 | D3D11_RESOURCE_MISC_SHARED_NTHANDLE.0) as u32
        } else {
            0
        },
    };
    let mut made = None;
    unsafe { device.CreateTexture2D(&d, None, Some(&mut made)) }.map_err(mf)?;
    made.ok_or_else(|| err("Media Foundation: no texture made"))
}

impl Plane {
    fn new(device: &ID3D11Device, size: (u32, u32), format: DXGI_FORMAT) -> Result<Self, Error> {
        // only sampled by the renderer, as its import describes it: the split writes elsewhere and copies in
        let texture = texture(
            device,
            size,
            format,
            D3D11_BIND_SHADER_RESOURCE.0 as u32,
            true,
        )?;
        let handle = unsafe {
            texture
                .cast::<IDXGIResource1>()
                .map_err(mf)?
                .CreateSharedHandle(
                    None,
                    (DXGI_SHARED_RESOURCE_READ | DXGI_SHARED_RESOURCE_WRITE).0,
                    windows::core::PCWSTR::null(),
                )
                .map_err(mf)?
        };
        Ok(Self {
            handle,
            format,
            width: size.0,
            height: size.1,
            texture,
        })
    }

    /// Its rows copied back into memory, `row` bytes each.
    fn rows(&self, row: usize, rows: usize, out: &mut [u8]) {
        let Some(g) = gpu() else { return };
        let mut staging = None;
        let Ok(m) = (unsafe { map_copy(&g.device, &self.texture, 0, &mut staging) }) else {
            return;
        };
        for y in 0..rows.min(m.rows) {
            // SAFETY: the mapped texture holds `m.rows` rows of `m.pitch` bytes, at least `row` of them its own
            let src = unsafe { std::slice::from_raw_parts(m.base.add(y * m.pitch), row) };
            out[y * row..(y + 1) * row].copy_from_slice(src);
        }
    }
}

impl Shared {
    fn new(
        device: &ID3D11Device,
        (width, height): (u32, u32),
        depth: Depth,
    ) -> Result<Self, Error> {
        let [luma, chroma] = depth.planes();
        static KEY: AtomicU64 = AtomicU64::new(1);
        Ok(Self {
            key: KEY.fetch_add(1, Ordering::Relaxed),
            width,
            height,
            planes: [
                Plane::new(device, (width, height), luma)?,
                Plane::new(device, (width / 2, height / 2), chroma)?,
            ],
            depth,
        })
    }

    /// Its planes copied back into memory, packed as [`Layout::Nv12`] (for 10 bits, `Layout::Yuv`) lays them out for a `w` × `h` picture: for what
    /// needs bytes (a still read by the CPU, a renderer that cannot open it).
    pub fn packed(&self, w: u32, h: u32) -> Vec<u8> {
        let (w, h, b) = (w as usize, h as usize, self.depth.bytes());
        let mut out = vec![0u8; b * Layout::Nv12(YuvMatrix::Bt709).bytes(w as u32, h as u32)];
        let (y, uv) = out.split_at_mut(w * h * b);
        self.planes[0].rows(w * b, h, y);
        self.planes[1].rows(w.div_ceil(2) * 2 * b, h.div_ceil(2), uv);
        out
    }
}

/// A clip's frames split into planes on the GPU ([`Shared`]): the decoder's frame copied into a texture of its format the
/// shader reads, and the two planes it writes, copied from there into a shared frame. The decoder's own textures are
/// bound for decoding only, and the shared ones for sampling only, as the renderer's import describes them.
struct Split {
    frame: ID3D11Texture2D,
    luma: ID3D11ShaderResourceView,
    chroma: ID3D11ShaderResourceView,
    planes: [(ID3D11Texture2D, ID3D11UnorderedAccessView); 2],
    size: (u32, u32),
    depth: Depth,
}

/// The shader that splits a frame into its planes, compiled once.
fn splitter() -> Option<&'static ID3D11ComputeShader> {
    // SAFETY: the blob is the compiled shader, read while held
    static SPLIT: OnceLock<Option<ID3D11ComputeShader>> = OnceLock::new();
    SPLIT
        .get_or_init(|| unsafe {
            const HLSL: &str = "Texture2D<float> L : register(t0);
Texture2D<float2> C : register(t1);
RWTexture2D<unorm float> Y : register(u0);
RWTexture2D<unorm float2> UV : register(u1);
[numthreads(8, 8, 1)]
void main(uint3 id : SV_DispatchThreadID) {
    uint w, h;
    Y.GetDimensions(w, h);
    if (id.x < w && id.y < h) Y[id.xy] = L.Load(int3(id.xy, 0));
    UV.GetDimensions(w, h);
    if (id.x < w && id.y < h) UV[id.xy] = C.Load(int3(id.xy, 0));
}
";
            let g = gpu()?;
            let mut blob = None::<ID3DBlob>;
            D3DCompile(
                HLSL.as_ptr().cast(),
                HLSL.len(),
                windows::core::s!("split"),
                None,
                None,
                windows::core::s!("main"),
                windows::core::s!("cs_5_0"),
                0,
                0,
                &mut blob,
                None,
            )
            .ok()?;
            let blob = blob?;
            let code = std::slice::from_raw_parts(
                blob.GetBufferPointer() as *const u8,
                blob.GetBufferSize(),
            );
            let mut shader = None;
            g.device
                .CreateComputeShader(code, None, Some(&mut shader))
                .ok()?;
            shader
        })
        .as_ref()
}

impl Split {
    fn new(device: &ID3D11Device, size: (u32, u32), depth: Depth) -> Result<Self, Error> {
        let (w, h) = size;
        let [luma, chroma] = depth.planes();
        let frame = texture(
            device,
            size,
            depth.frame(),
            D3D11_BIND_SHADER_RESOURCE.0 as u32,
            false,
        )?;
        // read by its planes: Y′ as R8, CbCr as R8G8, or their 16-bit kin
        let srv = |format| -> Result<ID3D11ShaderResourceView, Error> {
            let d = D3D11_SHADER_RESOURCE_VIEW_DESC {
                Format: format,
                ViewDimension: D3D11_SRV_DIMENSION_TEXTURE2D,
                Anonymous: D3D11_SHADER_RESOURCE_VIEW_DESC_0 {
                    Texture2D: D3D11_TEX2D_SRV {
                        MostDetailedMip: 0,
                        MipLevels: 1,
                    },
                },
            };
            let mut v = None;
            unsafe { device.CreateShaderResourceView(&frame, Some(&d), Some(&mut v)) }
                .map_err(mf)?;
            v.ok_or_else(|| err("Media Foundation: no view of a frame's plane"))
        };
        let plane = |size, format| -> Result<_, Error> {
            let t = texture(
                device,
                size,
                format,
                D3D11_BIND_UNORDERED_ACCESS.0 as u32,
                false,
            )?;
            let d = D3D11_UNORDERED_ACCESS_VIEW_DESC {
                Format: format,
                ViewDimension: D3D11_UAV_DIMENSION_TEXTURE2D,
                Anonymous: D3D11_UNORDERED_ACCESS_VIEW_DESC_0 {
                    Texture2D: D3D11_TEX2D_UAV { MipSlice: 0 },
                },
            };
            let mut v = None;
            unsafe { device.CreateUnorderedAccessView(&t, Some(&d), Some(&mut v)) }.map_err(mf)?;
            let v = v.ok_or_else(|| err("Media Foundation: no view to write a plane"))?;
            Ok((t, v))
        };
        Ok(Self {
            luma: srv(luma)?,
            chroma: srv(chroma)?,
            planes: [plane((w, h), luma)?, plane((w / 2, h / 2), chroma)?],
            frame,
            size,
            depth,
        })
    }

    /// `area` of the decoder's texture `tex` (slice `slice`) split into `into`'s planes, queued on `context`.
    ///
    /// # Safety
    /// The caller holds the device ([`Held`]): the shader's bindings are the context's state, which another clip's
    /// thread would change between these calls.
    unsafe fn run(
        &self,
        context: &ID3D11DeviceContext,
        tex: &ID3D11Texture2D,
        slice: u32,
        area: &D3D11_BOX,
        shader: &ID3D11ComputeShader,
        into: &Shared,
    ) {
        unsafe {
            context.CopySubresourceRegion(&self.frame, 0, 0, 0, 0, tex, slice, Some(area));
            context.CSSetShader(shader, None);
            context.CSSetShaderResources(
                0,
                Some(&[Some(self.luma.clone()), Some(self.chroma.clone())]),
            );
            let uavs = [
                Some(self.planes[0].1.clone()),
                Some(self.planes[1].1.clone()),
            ];
            context.CSSetUnorderedAccessViews(0, 2, Some(uavs.as_ptr()), None);
            context.Dispatch(self.size.0.div_ceil(8), self.size.1.div_ceil(8), 1);
            // unbound, so the next use of these textures elsewhere sees them free
            context.CSSetShaderResources(0, Some(&[None, None]));
            context.CSSetUnorderedAccessViews(0, 2, Some([None, None].as_ptr()), None);
            context.CSSetShader(None::<&ID3D11ComputeShader>, None);
            for (plane, (t, _)) in into.planes.iter().zip(&self.planes) {
                context.CopyResource(&plane.texture, t);
            }
        }
    }
}

/// The decoders' device held by this thread ([`ID3D11Multithread`]), let go when dropped.
/// An event of the clip's own ([`Clip::done`]), closed with it.
struct Event(HANDLE);

impl Drop for Event {
    fn drop(&mut self) {
        unsafe {
            let _ = CloseHandle(self.0);
        }
    }
}

pub(crate) struct Held(ID3D11Multithread);

impl Held {
    pub(crate) fn new(device: &ID3D11Device) -> Result<Self, Error> {
        let m = device.cast::<ID3D11Multithread>().map_err(mf)?;
        unsafe { m.Enter() };
        Ok(Self(m))
    }
}

impl Drop for Held {
    fn drop(&mut self) {
        unsafe { self.0.Leave() };
    }
}

/// A clip's place on the GPU ([`super::places`]), given back when the clip closes or leaves it.
struct Seat {
    _place: super::places::Place,
    memory: crate::memory::video::share::Held,
}

/// The decoders' adapter's video memory: this process's usage and the budget the system gives it, in bytes.
fn video_memory(g: &Gpu) -> Option<(u64, u64)> {
    unsafe {
        let adapter = g
            .device
            .cast::<IDXGIDevice>()
            .ok()?
            .GetAdapter()
            .ok()?
            .cast::<IDXGIAdapter3>()
            .ok()?;
        let figure = crate::memory::video::adapter(&adapter)?;
        Some((figure.used, figure.budget))
    }
}

/// Why a reader could not be made.
enum Open {
    /// no decoder for this codec on this computer
    NoDecoder,
    Failed(Error),
}

impl Open {
    fn error(self) -> Error {
        match self {
            Open::NoDecoder => err("Media Foundation: no decoder"),
            Open::Failed(e) => e,
        }
    }
}

/// What a source reader is made to do.
#[derive(Clone, Copy, PartialEq)]
enum Kind {
    /// put out the samples as they are stored, not decoded
    Stored,
    /// decode, with the advanced video processor after the decoder: NV12 or RGB32 ([`set_output`])
    Processed,
    /// decode, with no video processor: the decoder's own Y′CbCr ([`set_own_output`]). The video processor's P010
    /// from an 8-bit decoder came with its chroma all zero (H.264, BEAR-PC).
    Own,
}

/// A source reader for the clip of this kind, decoding on `gpu` when given.
fn reader(path: &Path, kind: Kind, gpu: Option<&Gpu>) -> Result<IMFSourceReader, Open> {
    let fail = |e| Open::Failed(mf(e));
    unsafe {
        let mut attrs: Option<IMFAttributes> = None;
        MFCreateAttributes(&mut attrs, 3).map_err(fail)?;
        let attrs = attrs.ok_or_else(|| Open::Failed(err("Media Foundation: no attributes")))?;
        if kind == Kind::Processed {
            attrs
                .SetUINT32(&MF_SOURCE_READER_ENABLE_ADVANCED_VIDEO_PROCESSING, 1)
                .map_err(fail)?;
        }
        if kind != Kind::Stored {
            attrs
                .SetUINT32(&MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, 1)
                .map_err(fail)?;
            if let Some(g) = gpu {
                attrs
                    .SetUnknown(&MF_SOURCE_READER_D3D_MANAGER, &g.manager)
                    .map_err(fail)?;
            }
        }
        let url = HSTRING::from(path.as_os_str());
        MFCreateSourceReaderFromURL(&url, &attrs)
            .map_err(|e| Open::Failed(err(format!("{}: {}", path.display(), mf(e)))))
    }
}

fn video_type(subtype: &GUID) -> Result<IMFMediaType, windows::core::Error> {
    unsafe {
        let t = MFCreateMediaType()?;
        t.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video)?;
        t.SetGUID(&MF_MT_SUBTYPE, subtype)?;
        Ok(t)
    }
}

/// What a decoding reader puts out.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Out {
    /// BGRA, from the video processor
    Rgb32,
    /// NV12 in this matrix, turned into RGB on the GPU
    Nv12(YuvMatrix),
    /// the decoder's own P010 or NV12 ([`Kind::Own`]), laid out as this `Layout::Yuv` or `Layout::Nv12`, the clip's
    /// colour on it
    Own(Layout),
}

/// Sets what a [`Kind::Processed`] reader puts out: NV12 (`Layout::Nv12`, turned into RGB on the GPU) where that keeps
/// the picture as it was, a clip not turned (the video processor turns RGB32 upright) in limited range; else RGB32.
/// NV12 is 3 MB a 1080p frame to copy and upload instead of 8, with no conversion on the CPU. The type is chosen from
/// the stored one before any is set, so the reader builds its decoder's chain once: setting RGB32 first and NV12 after,
/// as before, loaded and set up the video processor for nothing (80 to 130 ms of a cold open). NV12's matrix as the
/// decoder says; unsaid, BT.709 from 720 lines up, as the video processor's own conversion took it.
fn set_output(r: &IMFSourceReader, path: &Path) -> Result<Out, Open> {
    let fail = |e| Open::Failed(mf(e));
    unsafe {
        let native = r.GetNativeMediaType(STREAM, 0).map_err(fail)?;
        let upright = native.GetUINT32(&MF_MT_VIDEO_ROTATION).unwrap_or(0) == 0;
        let limited = native.GetUINT32(&MF_MT_VIDEO_NOMINAL_RANGE).unwrap_or(2) != 1;
        if upright && limited {
            let t = video_type(&MFVideoFormat_NV12).map_err(fail)?;
            match r.SetCurrentMediaType(STREAM, None, &t) {
                Ok(()) => {
                    let now = r.GetCurrentMediaType(STREAM).map_err(fail)?;
                    let (_, h) = frame_size(&now).map_err(Open::Failed)?;
                    return Ok(Out::Nv12(
                        match now.GetUINT32(&MF_MT_YUV_MATRIX).unwrap_or(0) {
                            2 => YuvMatrix::Bt601,
                            1 => YuvMatrix::Bt709,
                            _ if h >= 720 => YuvMatrix::Bt709,
                            _ => YuvMatrix::Bt601,
                        },
                    ));
                }
                Err(e) if e.code() == MF_E_TOPO_CODEC_NOT_FOUND => return Err(Open::NoDecoder),
                // a decoder that puts out no NV12: RGB32, through the video processor
                Err(_) => {}
            }
        }
        let t = video_type(&MFVideoFormat_RGB32).map_err(fail)?;
        r.SetCurrentMediaType(STREAM, None, &t).map_err(|e| {
            if e.code() == MF_E_TOPO_CODEC_NOT_FOUND {
                Open::NoDecoder
            } else {
                Open::Failed(err(format!("{}: no decoder: {}", path.display(), mf(e))))
            }
        })?;
        Ok(Out::Rgb32)
    }
}

/// Sets a [`Kind::Own`] reader to put out the decoder's P010, else NV12, and says how it is turned into RGB; None when
/// it takes neither.
fn set_own_output(r: &IMFSourceReader, colour: Source) -> Option<Layout> {
    unsafe {
        [MFVideoFormat_P010, MFVideoFormat_NV12].iter().find(|s| {
            video_type(s).is_ok_and(|t| r.SetCurrentMediaType(STREAM, None, &t).is_ok())
        })?;
    }
    own_layout(r, colour)
}

/// A decoding reader and what it puts out, the clip's colour (sRGB unless [`Out::Own`]) and turn, and its seat on the
/// GPU when it decodes there.
struct Reading {
    reader: IMFSourceReader,
    out: Out,
    colour: Source,
    turn: u8,
    seat: Option<Seat>,
    /// its place among the software decoders ([`super::places::software`]) when it decodes in software
    cpu: Option<super::places::Place>,
}

/// A decoding reader on `gpu` when given: a clip in its own colour, or of more than 8 bits, read as the decoder's own
/// Y′CbCr ([`Kind::Own`]) and turned into 16-bit RGBA here; else NV12 or RGB32 as [`set_output`] chooses. The advanced
/// video processor turns RGB32 upright itself (MF_MT_VIDEO_ROTATION): no turn is left to do. NV12 is not used for a
/// turned clip, and Y′CbCr's turn is the picture's.
fn reading(
    path: &Path,
    interpretation: Option<Source>,
    gpu: Option<&Gpu>,
) -> Result<Reading, Open> {
    let r = reader(path, Kind::Processed, gpu)?;
    let native = unsafe { r.GetNativeMediaType(STREAM, 0) }.map_err(|e| Open::Failed(mf(e)))?;
    // what a person said it was recorded in, over its tags
    let colour = interpretation.unwrap_or_else(|| colour_of(&native));
    if !colour.is_srgb() || more_than_8_bits(&native) {
        let own = reader(path, Kind::Own, gpu)
            .ok()
            .and_then(|o| Some((set_own_output(&o, colour)?, o)));
        if let Some((layout, own)) = own {
            if gpu.is_none() {
                few_threads(&own);
            }
            let now =
                unsafe { own.GetCurrentMediaType(STREAM) }.map_err(|e| Open::Failed(mf(e)))?;
            let turn = unsafe { native.GetUINT32(&MF_MT_VIDEO_ROTATION) }.unwrap_or(0) / 90 % 4;
            return Ok(Reading {
                reader: own,
                out: Out::Own(layout),
                // the decoder may say the light only on its own output's type
                colour: with_light(colour, &now),
                turn: turn as u8,
                seat: None,
                cpu: gpu.is_none().then(|| super::places::software().hold()),
            });
        }
    }
    // camera Log is read only as its planes, which the renderer reads as code values: without them, ffmpeg's
    if colour.is_log() {
        return Err(Open::NoDecoder);
    }
    // no Y′CbCr output: as before, which knows no colour but sRGB's
    let out = set_output(&r, path)?;
    if gpu.is_none() {
        few_threads(&r);
    }
    Ok(Reading {
        reader: r,
        out,
        colour: Source::SRGB,
        turn: 0,
        seat: None,
        cpu: gpu.is_none().then(|| super::places::software().hold()),
    })
}

/// Threads a clip's software decoder gets here. Media Foundation's own choice goes by the processors, and a decoder
/// keeps a picture or more for each thread: twenty 4K clips held 10.6 GB so and 7.6 GB with four threads each, in the
/// same time and for a fifth less work (#3091). Four decode one 4K clip at about twice its 60 frames a second.
const THREADS: usize = 4;

/// Has a reader's software decoder split its work over [`THREADS`] at most. Set once the reader's output is: before,
/// it has no decoder yet. The H.264 decoder takes it through its codec interface; HEVC's has none, and takes it among
/// its attributes.
fn few_threads(r: &IMFSourceReader) {
    let n = super::cpu::threads().min(THREADS) as u32;
    // SAFETY: plain calls on the reader's own decoder, before it is given anything to decode
    unsafe {
        if let Some(codec) = of_decoder::<ICodecAPI>(r) {
            let _ = codec.SetValue(&CODECAPI_AVDecNumWorkerThreads, &VARIANT::from(n as i32));
        } else if let Some(attributes) =
            of_decoder::<IMFTransform>(r).and_then(|d| d.GetAttributes().ok())
        {
            let _ = attributes.SetUINT32(&CODECAPI_AVDecNumWorkerThreads, n);
        }
    }
}

/// An interface of a reader's decoder.
fn of_decoder<T: Interface>(r: &IMFSourceReader) -> Option<T> {
    let mut found: *mut std::ffi::c_void = std::ptr::null_mut();
    // SAFETY: on success `found` is a `T` with a reference of its own, which `from_raw` takes over
    unsafe {
        r.GetServiceForStream(STREAM, &GUID::zeroed(), &T::IID, &mut found)
            .ok()?;
        (!found.is_null()).then(|| T::from_raw(found))
    }
}

/// What the GPU said to a clip asking for a reader there.
enum OnGpu {
    Got(Reading),
    /// no place free now (its throughput or video memory): it may get one later
    NoPlace,
    /// the GPU does not take it (its reader failed, or comes out as RGB32 through the video processor, which hides
    /// whether the decoder before it ran on the GPU, [`on_video_engine`]): software for good
    Refused,
    NoDecoder,
}

/// A reader decoding on the GPU, with its place there ([`super::places`]: room in the decoder's throughput and in video
/// memory for the frames the clip keeps). `place`: the one a clip read ahead for a coming cut comes with.
fn gpu_reading(path: &Path, interpretation: Option<Source>, place: Option<Place>) -> OnGpu {
    let Some(g) = gpu() else {
        return OnGpu::Refused;
    };
    // the place is held before the reader opens, so clips opening together cannot all pass one free place and each
    // build a hardware decoder only to drop it
    let Some(place) = place.or_else(|| super::places::places().take(0)) else {
        return OnGpu::NoPlace;
    };
    match super::cpu::raised(|| reading(path, interpretation, Some(g))) {
        Ok(r) if r.out != Out::Rgb32 => {
            // its size is known once the reader is: the frames it keeps against the adapter's budget
            let size = unsafe { r.reader.GetCurrentMediaType(STREAM) }
                .ok()
                .and_then(|t| shown_size(&t, true).ok())
                .unwrap_or((3840, 2160));
            let bytes = u64::from(size.0) * u64::from(size.1) * 3 / 2 * KEPT;
            let on = crate::memory::video::share::On::Process;
            let Some(memory) = crate::memory::video::share::ask(bytes, on, || video_memory(g))
            else {
                return OnGpu::NoPlace;
            };
            OnGpu::Got(Reading {
                seat: Some(Seat {
                    _place: place,
                    memory,
                }),
                ..r
            })
        }
        Err(Open::NoDecoder) => OnGpu::NoDecoder,
        Ok(_) | Err(Open::Failed(_)) => OnGpu::Refused,
    }
}

/// A decoding reader, on the GPU when `on_gpu` and it has a place there ([`gpu_reading`]), else in software; and
/// whether the clip may still move onto the GPU later (it was only short of a place).
fn decoding(
    path: &Path,
    interpretation: Option<Source>,
    on_gpu: bool,
    start: Start,
) -> Result<(Reading, bool), Open> {
    let software = || super::cpu::raised(|| reading(path, interpretation, None));
    if !on_gpu {
        return Ok((software()?, false));
    }
    let place = match start {
        Start::Asks => None,
        Start::With(place) => Some(place),
        Start::Software => return Ok((software()?, true)),
    };
    match gpu_reading(path, interpretation, place) {
        OnGpu::Got(r) => Ok((r, false)),
        OnGpu::NoDecoder => Err(Open::NoDecoder),
        OnGpu::NoPlace => Ok((software()?, true)),
        OnGpu::Refused => Ok((software()?, false)),
    }
}

/// A clip's colour from its tags (the source's, as `colr` and the stream's VUI say), as the ffmpeg backend reads
/// ffprobe's: unknown or missing tags are sRGB / BT.709. A PQ clip's light as [`with_light`].
fn colour_of(t: &IMFMediaType) -> Source {
    let get = |key| unsafe { t.GetUINT32(key) }.unwrap_or(0);
    // MFVideoPrimaries_DCI_P3 (11), and Display_P3 (13), newer than these bindings
    let primaries = match get(&MF_MT_VIDEO_PRIMARIES) {
        9 => Primaries::Bt2020,
        11 | 13 => Primaries::DisplayP3,
        _ => Primaries::Bt709,
    };
    // MFVideoTransFunc_2084, _HLG, _10 (linear)
    let transfer = match get(&MF_MT_TRANSFER_FUNCTION) {
        15 => Transfer::Pq,
        16 => Transfer::Hlg,
        1 => Transfer::Linear,
        _ => Transfer::Srgb,
    };
    with_light(
        Source {
            primaries,
            transfer,
            peak: 0,
            input: None,
        },
        t,
    )
}

/// With a PQ clip's HDR10 light where a type says it (MaxCLL, else its mastering display's peak, cd/m²) and it was not
/// said already.
fn with_light(colour: Source, t: &IMFMediaType) -> Source {
    if colour.peak > 0 {
        return colour;
    }
    let get = |key| {
        unsafe { t.GetUINT32(key) }
            .ok()
            .map(f64::from)
            .filter(|v| *v > 0.0)
    };
    colour.with_light(
        get(&MF_MT_MAX_LUMINANCE_LEVEL),
        get(&MF_MT_MAX_MASTERING_LUMINANCE),
    )
}

/// Whether the stream says it is stored in more than 8 bits: HEVC Main 10 (eAVEncH265VProfile_Main_420_10). AV1's
/// decoder offers the same outputs, P010 among them, for 8 and 10 bits, and its type carries the bit depth only deep
/// in the sequence header, so an AV1 clip tagged SDR is read in 8 bits as before.
fn more_than_8_bits(native: &IMFMediaType) -> bool {
    unsafe {
        native.GetGUID(&MF_MT_SUBTYPE).ok() == Some(MFVideoFormat_HEVC)
            && native.GetUINT32(&MF_MT_VIDEO_PROFILE).unwrap_or(0) == 2
    }
}

/// How a reader's P010 (10-bit 4:2:0, what an HEVC Main 10 or AV1 decoder puts out) or NV12 ([`Kind::Own`]) is laid
/// out for the renderer, which turns it into RGB on the GPU: NV12 where that describes it (8 bits, limited range),
/// else `Layout::Yuv`, rather than by the video processor into 8-bit RGB32, which would lose its bits and may
/// convert its colour itself.
fn own_layout(r: &IMFSourceReader, colour: Source) -> Option<Layout> {
    unsafe {
        let now = r.GetCurrentMediaType(STREAM).ok()?;
        let sixteen = match now.GetGUID(&MF_MT_SUBTYPE).ok()? {
            s if s == MFVideoFormat_P010 => true,
            s if s == MFVideoFormat_NV12 => false,
            _ => return None,
        };
        let native = r.GetNativeMediaType(STREAM, 0).ok();
        let said = |key| {
            now.GetUINT32(key)
                .ok()
                .filter(|v| *v != 0)
                .or_else(|| native.as_ref()?.GetUINT32(key).ok())
                .unwrap_or(0)
        };
        let (_, h) = frame_size(&now).ok()?;
        // MFVideoTransferMatrix: BT709 1, BT601 2, BT2020_10 4, BT2020_12 5; unsaid, as the primaries say
        let matrix = match said(&MF_MT_YUV_MATRIX) {
            1 => YuvMatrix::Bt709,
            2 => YuvMatrix::Bt601,
            4 | 5 => YuvMatrix::Bt2020,
            _ if colour.primaries == Primaries::Bt2020 => YuvMatrix::Bt2020,
            _ if h >= 720 => YuvMatrix::Bt709,
            _ => YuvMatrix::Bt601,
        };
        // MFNominalRange_0_255
        let full_range = said(&MF_MT_VIDEO_NOMINAL_RANGE) == 1;
        Some(if !sixteen && !full_range {
            Layout::Nv12(matrix)
        } else {
            Layout::yuv420(matrix, sixteen, full_range)
        })
    }
}

/// The part of a frame shown (MF_MT_MINIMUM_DISPLAY_APERTURE, an MFVideoArea: offsets, then width and height), when
/// the type says.
fn aperture(t: &IMFMediaType) -> Option<(u32, u32)> {
    let mut area = [0u8; 16];
    unsafe { t.GetBlob(&MF_MT_MINIMUM_DISPLAY_APERTURE, &mut area, None) }.ok()?;
    let w = i32::from_le_bytes(area[8..12].try_into().ok()?);
    let h = i32::from_le_bytes(area[12..16].try_into().ok()?);
    Some((u32::try_from(w).ok()?, u32::try_from(h).ok()?))
}

fn frame_size(t: &IMFMediaType) -> Result<(u32, u32), Error> {
    let v = unsafe { t.GetUINT64(&MF_MT_FRAME_SIZE) }.map_err(mf)?;
    Ok(((v >> 32) as u32, v as u32))
}

/// The size of the picture a type shows. A Y′CbCr frame may be stored taller than it is shown (1088 rows for 1080),
/// and the decoder often says so only once the first frame is read, when the type changes: the rows shown, by its
/// aperture. RGB32 comes from the video processor already cut to what is shown.
fn shown_size(t: &IMFMediaType, yuv: bool) -> Result<(u32, u32), Error> {
    let size = frame_size(t)?;
    Ok(match aperture(t) {
        Some((w, h)) if yuv && w <= size.0 && h <= size.1 && w > 0 && h > 0 => (w & !1, h & !1),
        _ => size,
    })
}

/// A sample as stored: its time (100 ns ticks), its duration (seconds) and whether it is a key frame.
type Stored = (i64, f64, bool);

/// The clip's samples as stored, in the order they are decoded in, read without decoding. It reads every sample, so it
/// takes as long as reading the file: about 1 ms a MB on BEAR-PC, 10 ms for 10 s of 1080p and 250 ms for two minutes.
fn sample_times(path: &Path) -> Result<Vec<Stored>, Error> {
    start()?;
    let probe = reader(path, Kind::Stored, None).map_err(Open::error)?;
    let mut samples = vec![];
    loop {
        let (mut flags, mut sample) = (0u32, None::<IMFSample>);
        unsafe {
            probe
                .ReadSample(STREAM, 0, None, Some(&mut flags), None, Some(&mut sample))
                .map_err(mf)?
        };
        if let Some(s) = sample {
            let at = unsafe { s.GetSampleTime() }.unwrap_or(0);
            let d = unsafe { s.GetSampleDuration() }.unwrap_or(0) as f64 / TICKS;
            let key = unsafe { s.GetUINT32(&MFSampleExtension_CleanPoint) }.is_ok_and(|v| v != 0);
            samples.push((at, d, key));
        }
        if flags & MF_SOURCE_READERF_ENDOFSTREAM.0 as u32 != 0 {
            break;
        }
    }
    Ok(samples)
}

impl Backend for MediaFoundation {
    fn name(&self) -> &'static str {
        "mediafoundation"
    }

    fn open_clip(&self, path: &Path, colour: Option<Source>) -> Result<Box<dyn Decoder>, Error> {
        open_video(path, colour, true, Start::Asks)
    }

    fn places(&self) -> Option<&'static Places> {
        gpu().map(|_| super::places::places())
    }

    fn has_room(&self, clip: u64, software: bool) -> bool {
        !software && gpu().is_some() && super::places::places().offer(clip)
            || super::places::software().offer(clip)
    }

    fn open_preroll(
        &self,
        path: &Path,
        colour: Option<Source>,
        start: Start,
    ) -> Result<Box<dyn Decoder>, Error> {
        open_video(path, colour, true, start)
    }
}

/// Opens a clip, on the GPU when `on_gpu` and it takes it; `interpretation`, when said, is its colour over its tags'.
fn open_video(
    path: &Path,
    interpretation: Option<Source>,
    on_gpu: bool,
    start: Start,
) -> Result<Box<dyn Decoder>, Error> {
    self::start()?;
    let path = &plain(path);
    // the samples' times are read on a thread of their own while the decoder is set up, which takes as long or longer
    let (decode, samples) = std::thread::scope(|s| {
        let scan = std::thread::Builder::new()
            .name("moga-mf-times".into())
            .spawn_scoped(s, || {
                super::scanned("media-foundation", path, || sample_times(path))
            });
        let decode = decoding(path, interpretation, on_gpu, start);
        let samples = match scan {
            Ok(t) => t
                .join()
                .unwrap_or_else(|_| Err(err("Media Foundation: reading the sample times failed"))),
            Err(_) => super::scanned("media-foundation", path, || sample_times(path)),
        };
        (decode, samples)
    });
    // a codec this computer has no decoder for goes to ffmpeg
    let (decode, wants_gpu) = match decode {
        Ok(d) => d,
        Err(Open::NoDecoder) => {
            return super::ffmpeg::Ffmpeg::default().open_clip(path, interpretation);
        }
        Err(Open::Failed(e)) => return Err(e),
    };
    let mut samples = samples?;
    if samples.is_empty() {
        return Err(err(format!("{} has no video frames", path.display())));
    }
    // frame times from the first frame shown, as ffprobe's from the stream's start. Media Foundation truncates the
    // file's own time base to 100 ns, so a frame exactly halfway between two stills (frame 2 of a 24 fps clip in a
    // 30 fps film) would land under the mark and show a still early: a tick more puts every time at or past its own
    samples.sort_by_key(|s| s.0);
    let first = samples[0].0;
    let keys = (0..samples.len()).filter(|&i| samples[i].2).collect();
    let start = first as f64 / TICKS;
    let timing = timing_of(
        samples
            .into_iter()
            .map(|(t, d, _)| ((t - first + 1) as f64 / TICKS, d))
            .collect(),
    );
    let now = unsafe { decode.reader.GetCurrentMediaType(STREAM) }.map_err(mf)?;
    let size = shown_size(&now, decode.out != Out::Rgb32)?;
    Ok(Box::new(Clip {
        reader: decode.reader,
        fresh: true,
        path: path.clone(),
        start,
        timing,
        keys,
        turn: decode.turn,
        size,
        next: Some(0),
        pool: Pool::default(),
        out: decode.out,
        colour: decode.colour,
        interpretation,
        wants_gpu,
        seat: decode.seat,
        cpu: decode.cpu,
        staging: None,
        split: None,
        done: None,
        way: None,
        pace: Pace::default(),
        passed: 0,
        queued: VecDeque::new(),
        stop: super::Stop::default(),
    }))
}

struct Clip {
    reader: IMFSourceReader,
    /// the reader has put out no frame yet: Windows' H.264 decoder binds the thread that asks for the first to one core
    /// at a time, and a lowered thread may never get a core that another program keeps busy (#2606)
    fresh: bool,
    path: PathBuf,
    /// its colour interpretation, kept for the readers it opens again
    interpretation: Option<Source>,
    start: f64,
    timing: Timing,
    /// its key frames, in the order shown
    keys: Vec<usize>,
    turn: u8,
    size: (u32, u32),
    /// the frame the reader puts out next, when it is known (after a seek it is not, until a frame comes)
    next: Option<usize>,
    /// buffers of frames let go, to decode the next into: a 1080p frame is 8 MB, and a new one zeroed here and freed on
    /// the drawing thread each frame cost that thread 1.7 ms on BEAR-PC
    pool: Pool,
    /// what the reader puts out
    out: Out,
    /// its colour from its tags, on every picture; sRGB unless [`Out::Own`]
    colour: Source,
    /// held while the clip decodes on the GPU
    seat: Option<Seat>,
    /// held while it decodes in software
    cpu: Option<super::places::Place>,
    /// it may decode on the GPU: asked to, coming out as Y′CbCr, and the GPU has not failed on it. One decoding in
    /// software while the GPU had no place for it moves there at its next seek once one frees ([`Clip::enter_gpu`]).
    wants_gpu: bool,
    /// the texture a frame decoded on the GPU is copied into for the CPU to read, and how it was made
    staging: Option<(ID3D11Texture2D, D3D11_TEXTURE2D_DESC)>,
    /// where a frame is split into the planes it is handed over in
    split: Option<Split>,
    /// set by the decoders' [`Fence`] once what this clip waits for is done, for its thread to wait on
    done: Option<Event>,
    /// asked whether the clips on screen go first ([`Decoder::gives_way`])
    way: Option<Way>,
    /// how the read under way goes ([`Clip::keep_short`]), and the frames it passed over
    pace: Pace,
    passed: usize,
    /// what the decoders' [`Fence`] counts to as those are decoded, oldest first
    queued: VecDeque<u64>,
    /// set once the reader decoding it went ([`Decoder::cancel_with`])
    stop: super::Stop,
}

/// Which frame a presentation time is: the nearest one.
fn index_of(t: &[f64], at: f64) -> usize {
    let i = t.partition_point(|&x| x < at);
    if i == 0 {
        0
    } else if i >= t.len() || (at - t[i - 1]) < (t[i] - at) {
        i - 1
    } else {
        i
    }
}

/// The D3D11 texture behind a sample decoded with a device manager, and its slice.
fn texture_of(sample: &IMFSample) -> Option<(ID3D11Texture2D, u32)> {
    unsafe {
        let dxgi = sample
            .GetBufferByIndex(0)
            .ok()?
            .cast::<IMFDXGIBuffer>()
            .ok()?;
        let mut tex = std::ptr::null_mut();
        dxgi.GetResource(&ID3D11Texture2D::IID, &mut tex).ok()?;
        Some((
            ID3D11Texture2D::from_raw(tex),
            dxgi.GetSubresourceIndex().ok()?,
        ))
    }
}

/// Whether the GPU's video engine decoded the sample: the decoder writes only into textures bound to it. A clip it
/// refuses (5120×2880 H.264 on BEAR-PC's RTX 3090) is decoded by Media Foundation in software and still handed over as
/// a texture, bound only for the encoder.
fn on_video_engine(sample: &IMFSample) -> bool {
    texture_of(sample).is_some_and(|(tex, _)| {
        let mut desc = D3D11_TEXTURE2D_DESC::default();
        unsafe { tex.GetDesc(&mut desc) };
        desc.BindFlags & D3D11_BIND_DECODER.0 as u32 != 0
    })
}

/// Whether a reader at frame `next` reaches `index` by decoding on, not from the key frame before it. `keys`: the
/// clip's key frames, in order.
fn reads_on(next: usize, index: usize, keys: &[usize]) -> bool {
    let nearer = keys[..keys.partition_point(|&k| k <= index)]
        .last()
        .is_some_and(|&k| k >= next + LEAVES_OUT);
    index >= next && index - next <= AHEAD && !nearer
}

impl Clip {
    fn seek(&mut self, index: usize) -> Result<(), Error> {
        // to the key frame before it, by the key frame's own time: asked for the frame's, the reader takes the last key
        // frame decoded before that time. In an open GOP (x265's default) the frames shown just before a key frame are
        // decoded after it and need the frames before it, so the reader began at that key frame and gave it for them.
        // The source's duration leaves out the B-frame delay its sample times carry, so the last frames' times can be
        // past it and be refused: then a second earlier, and so on (frames before the one asked for are skipped by
        // their time)
        let from = match self.keys.partition_point(|&k| k <= index) {
            0 => index,
            n => self.keys[n - 1],
        };
        let mut at = ((self.timing.times[from] + self.start) * TICKS).round() as i64;
        loop {
            let pos = PROPVARIANT::from(at);
            match unsafe { self.reader.SetCurrentPosition(&GUID::zeroed(), &pos) } {
                Ok(()) => break,
                Err(e) if e.code() == MF_E_INVALID_POSITION && at > 0 => {
                    at = (at - TICKS as i64).max(0)
                }
                Err(e) => return Err(mf(e)),
            }
        }
        self.next = None;
        Ok(())
    }

    /// Leaves the GPU for a reader decoding in software, from the next frame asked for.
    fn leave_gpu(&mut self) -> Result<(), Error> {
        let (r, _) =
            decoding(&self.path, self.interpretation, false, Start::Asks).map_err(Open::error)?;
        let now = unsafe { r.reader.GetCurrentMediaType(STREAM) }.map_err(mf)?;
        self.size = shown_size(&now, r.out != Out::Rgb32)?;
        self.reader = r.reader;
        self.fresh = true;
        self.out = r.out;
        self.colour = r.colour;
        self.turn = r.turn;
        self.seat = None;
        self.cpu = r.cpu;
        self.wants_gpu = false;
        self.staging = None;
        self.next = None;
        Ok(())
    }

    /// Moves a clip decoding in software onto the GPU when it has a place there now, from the next frame asked for
    /// (called at a seek, which starts from a key frame either way). It stays in software when the GPU has none.
    fn enter_gpu(&mut self) -> Result<(), Error> {
        let r = match gpu_reading(&self.path, self.interpretation, None) {
            OnGpu::Got(r) => r,
            OnGpu::NoPlace => return Ok(()),
            // its software reader goes on
            OnGpu::Refused | OnGpu::NoDecoder => {
                self.wants_gpu = false;
                return Ok(());
            }
        };
        let now = unsafe { r.reader.GetCurrentMediaType(STREAM) }.map_err(mf)?;
        self.size = shown_size(&now, r.out != Out::Rgb32)?;
        self.reader = r.reader;
        self.fresh = true;
        self.out = r.out;
        self.colour = r.colour;
        self.turn = r.turn;
        self.seat = r.seat;
        self.cpu = None;
        self.next = None;
        Ok(())
    }

    /// Frame `index`, or None when it came from the GPU's reader but not from its video engine.
    fn read(&mut self, index: usize) -> Result<Option<Picture>, Error> {
        if !self.next.is_some_and(|n| reads_on(n, index, &self.keys)) {
            if self.seat.is_none() && self.wants_gpu {
                self.enter_gpu()?;
            }
            self.seek(index)?;
        }
        (self.pace, self.passed) = (Pace::default(), 0);
        self.queued.clear();
        loop {
            self.stop.check()?;
            let (mut flags, mut ts, mut sample) = (0u32, 0i64, None::<IMFSample>);
            let mut next = || unsafe {
                self.reader.ReadSample(
                    STREAM,
                    0,
                    None,
                    Some(&mut flags),
                    Some(&mut ts),
                    Some(&mut sample),
                )
            };
            if self.fresh {
                super::cpu::raised(next)
            } else {
                next()
            }
            .map_err(mf)?;
            self.fresh &= sample.is_none();
            if flags & MF_SOURCE_READERF_CURRENTMEDIATYPECHANGED.0 as u32 != 0 {
                let now = unsafe { self.reader.GetCurrentMediaType(STREAM) }.map_err(mf)?;
                self.size = shown_size(&now, self.out != Out::Rgb32)?;
                if let Out::Own(_) = self.out {
                    self.colour = with_light(self.colour, &now);
                }
            }
            let Some(sample) = sample else {
                if flags & MF_SOURCE_READERF_ENDOFSTREAM.0 as u32 != 0 {
                    self.next = None;
                    return Err(err(format!("frame {index}: the clip ended before it")));
                }
                continue;
            };
            if let Some(seat) = &self.seat {
                if !on_video_engine(&sample) {
                    return Ok(None);
                }
                seat.memory.made();
            }
            let shown = index_of(&self.timing.times, ts as f64 / TICKS - self.start);
            self.next = Some(shown + 1);
            if shown < index {
                self.keep_short(&sample, index - shown)?;
                continue;
            }
            // waits until the frame is decoded
            let picture = self.copy_out(&sample)?;
            if self.passed > 0 {
                let mut all = LATELY.lock().unwrap();
                let mut lately = all.get(&self.size).copied();
                self.pace.ends(Instant::now(), self.passed + 1, &mut lately);
                if let Some(lately) = lately {
                    all.insert(self.size, lately);
                }
            }
            return Ok(Some(picture));
        }
    }

    /// Waits until the video engine has no more than [`QUEUED`] frames of this clip to decode, `sample`'s the last and
    /// `left` still to come, while its cut leaves time for the clips on screen to have the engine in between ([`Pace`]).
    ///
    /// The source reader gives a frame as soon as its decoding is asked of the engine, so without this a clip reading on
    /// from a key frame asked for as many as the decoder has textures at once.
    fn keep_short(&mut self, sample: &IMFSample, left: usize) -> Result<(), Error> {
        let (Some((tex, _)), Some(fence)) = (texture_of(sample), decoder_fence()) else {
            return Ok(());
        };
        let Some(cuts) = self.way.as_ref().and_then(Way::cuts) else {
            // the playhead waits on it, or no cut does: it says nothing of the pace either
            (self.pace, self.passed) = (Pace::default(), 0);
            return Ok(());
        };
        self.passed += 1;
        // SAFETY: a read of the fence's count
        let counted = unsafe { fence.fence.GetCompletedValue() };
        while self.queued.front().is_some_and(|&v| v <= counted) {
            self.queued.pop_front();
        }
        let done = self.passed.saturating_sub(self.queued.len() + 1);
        let left = left + self.passed - done;
        let lately = LATELY.lock().unwrap().get(&self.size).copied();
        if !self
            .pace
            .gives_way(Instant::now(), done, left, lately, cuts)
        {
            return Ok(());
        }
        let device = unsafe { tex.GetDevice() }.map_err(mf)?;
        // SAFETY: the context is this device's, which is held
        let value = unsafe {
            let context = device.GetImmediateContext().map_err(mf)?;
            let _held = Held::new(&device)?;
            fence.signal(&context)?
        };
        self.queued.push_back(value);
        while self.queued.len() > QUEUED {
            let first = self.queued.pop_front().unwrap();
            self.wait_for(fence, first)?;
        }
        Ok(())
    }

    /// Waits, asleep and without holding the device the other clips' decoders share, until `fence` has counted to
    /// `value`.
    fn wait_for(&mut self, fence: &Fence, value: u64) -> Result<(), Error> {
        // SAFETY: the event is this clip's own, waited for on its one thread, and closed with the clip
        unsafe {
            if self.done.is_none() {
                self.done = Some(Event(
                    CreateEventW(None, false, false, PCWSTR::null()).map_err(mf)?,
                ));
            }
            let done = self.done.as_ref().unwrap().0;
            fence.fence.SetEventOnCompletion(value, done).map_err(mf)?;
            WaitForSingleObject(done, INFINITE);
        }
        Ok(())
    }

    /// The GPU's NV12 or P010 texture behind a sample, copied into one the CPU reads and mapped ([`map_copy`]). None
    /// for a sample in memory.
    fn map_texture(&mut self, sample: &IMFSample) -> Result<Option<Mapped>, Error> {
        let Some((tex, slice)) = texture_of(sample) else {
            return Ok(None);
        };
        let device = unsafe { tex.GetDevice() }.map_err(mf)?;
        unsafe { map_copy(&device, &tex, slice, &mut self.staging) }.map(Some)
    }

    /// The decoded NV12 or P010 frame behind a sample, handed to the renderer on the GPU: split (on the GPU, the shown size
    /// only) into the planes of one of the [`Shared`] frames no picture holds, once that is done. None when
    /// sharing is off or the sample is in memory (then it is copied back into memory as before).
    fn share(&mut self, sample: &IMFSample, layout: Layout) -> Result<Option<Picture>, Error> {
        if !SHARING.load(Ordering::Acquire) {
            return Ok(None);
        }
        let Some((tex, slice)) = texture_of(sample) else {
            return Ok(None);
        };
        // 4:2:0 is laid out in pairs of rows and columns
        let (w, h) = (self.size.0.div_ceil(2) * 2, self.size.1.div_ceil(2) * 2);
        let mut desc = D3D11_TEXTURE2D_DESC::default();
        unsafe { tex.GetDesc(&mut desc) };
        let Some(depth) = Depth::of(desc.Format) else {
            return Ok(None);
        };
        if desc.Width < w
            || desc.Height < h
            || (depth == Depth::Ten && !SHARING_WIDE.load(Ordering::Acquire))
        {
            return Ok(None);
        }
        let (Some(shader), Some(fence)) = (splitter(), decoder_fence()) else {
            return Ok(None);
        };
        let device = unsafe { tex.GetDevice() }.map_err(mf)?;
        let frames = match depth {
            Depth::Eight => &FRAMES,
            Depth::Ten => &WIDE_FRAMES,
        };
        let bytes = layout.bytes(w, h) as u64;
        let shared = frames.take((w, h), bytes, || Shared::new(&device, (w, h), depth))?;
        if (self.split.as_ref()).is_none_or(|s| s.size != (w, h) || s.depth != depth) {
            self.split = Some(Split::new(&device, (w, h), depth)?);
        }
        let split = self.split.as_ref().unwrap();
        let value = unsafe {
            let context = device.GetImmediateContext().map_err(mf)?;
            let area = D3D11_BOX {
                left: 0,
                top: 0,
                front: 0,
                right: w,
                bottom: h,
                back: 1,
            };
            let _held = Held::new(&device)?;
            split.run(&context, &tex, slice, &area, shader, &shared);
            fence.signal(&context)?
        };
        // the renderer's device sees the texture only once this device has written it: waited for here, on the clip's
        // own thread
        self.wait_for(fence, value)?;
        let mut p = Picture::new(self.size.0, self.size.1, layout, Vec::new(), self.turn);
        p.shared = Some(shared);
        p.opaque = true;
        Ok(Some(p))
    }

    /// A 4:2:0 sample's planes (`b` bytes a sample), readable while the result is held: from the GPU's texture or the
    /// sample's buffer in memory, checked to hold the shown size.
    fn planes(&mut self, sample: &IMFSample, b: usize) -> Result<Mapped, Error> {
        let (w, h) = (self.size.0 as usize, self.size.1 as usize);
        let m = match self.map_texture(sample)? {
            Some(m) => m,
            None => Mapped::in_memory(sample, w * b)?,
        };
        if m.pitch < w.div_ceil(2) * 2 * b || m.rows < h {
            return Err(err(format!(
                "Media Foundation: a 4:2:0 frame of {w}×{h} in {} rows at pitch {}",
                m.rows, m.pitch
            )));
        }
        Ok(m)
    }

    /// A 4:2:0 sample's planes, packed as `layout` (NV12, or `Layout::Yuv`) lays them out: its Y′ rows, then its
    /// CbCr rows, which start after the rows the decoder allocated (often more than shown: 1088 for 1080). A
    /// frame on the GPU is handed over there when it can be ([`Clip::share`]).
    fn copy_out_planes(&mut self, sample: &IMFSample, layout: Layout) -> Result<Picture, Error> {
        if let Some(p) = self.share(sample, layout)? {
            return Ok(p);
        }
        let (w, h) = (self.size.0 as usize, self.size.1 as usize);
        let b = layout.bytes_per_pixel() as usize;
        let mut pixels = self.pool.take(layout.bytes(w as u32, h as u32));
        let (row, cw, ch) = (w * b, w.div_ceil(2) * 2 * b, h.div_ceil(2));
        let m = self.planes(sample, b)?;
        let p = m.pitch;
        unsafe {
            for y in 0..h {
                let src = std::slice::from_raw_parts(m.base.add(y * p), row);
                pixels[y * row..(y + 1) * row].copy_from_slice(src);
            }
            let chroma = m.base.add(m.rows * p);
            let luma = h * row;
            for y in 0..ch {
                let src = std::slice::from_raw_parts(chroma.add(y * p), cw);
                pixels[luma + y * cw..luma + (y + 1) * cw].copy_from_slice(src);
            }
        }
        drop(m);
        let mut p = Picture::new(self.size.0, self.size.1, layout, pixels, self.turn);
        p.pool = Some(self.pool.clone());
        Ok(p)
    }

    /// A sample of the decoder's own Y′CbCr ([`Out::Own`]), its colour on it.
    fn copy_out_own(&mut self, sample: &IMFSample, layout: Layout) -> Result<Picture, Error> {
        let mut p = self.copy_out_planes(sample, layout)?;
        // from Y′CbCr, which has no alpha
        p.opaque = true;
        p.colour = self.colour;
        Ok(p)
    }

    fn copy_out(&mut self, sample: &IMFSample) -> Result<Picture, Error> {
        match self.out {
            Out::Nv12(m) => return self.copy_out_planes(sample, Layout::Nv12(m)),
            Out::Own(layout) => return self.copy_out_own(sample, layout),
            // only Y′CbCr decodes on the GPU ([`decoding`]): RGB32 is always in memory
            Out::Rgb32 => {}
        }
        let (w, h) = self.size;
        let (w, h) = (w as usize, h as usize);
        let mut pixels = self.pool.take(w * h * 4);
        unsafe {
            let buf = sample.ConvertToContiguousBuffer().map_err(mf)?;
            // a 2D buffer says where its top row is and its pitch (negative: stored bottom up)
            if let Ok(b2) = buf.cast::<IMF2DBuffer>() {
                let (mut scan0, mut pitch) = (std::ptr::null_mut(), 0i32);
                b2.Lock2D(&mut scan0, &mut pitch).map_err(mf)?;
                for y in 0..h {
                    let row = scan0.offset(y as isize * pitch as isize);
                    let row = std::slice::from_raw_parts(row, w * 4);
                    pixels[y * w * 4..(y + 1) * w * 4].copy_from_slice(row);
                }
                let _ = b2.Unlock2D();
            } else {
                let (mut ptr, mut len) = (std::ptr::null_mut(), 0u32);
                buf.Lock(&mut ptr, None, Some(&mut len)).map_err(mf)?;
                let n = pixels.len().min(len as usize);
                pixels[..n].copy_from_slice(std::slice::from_raw_parts(ptr, n));
                pixels[n..].fill(0);
                let _ = buf.Unlock();
            }
        }
        // RGB32 leaves alpha undefined: the frame is opaque
        for px in pixels.chunks_exact_mut(4) {
            px[3] = 255;
        }
        let mut p = Picture::new(self.size.0, self.size.1, Layout::Bgra8, pixels, self.turn);
        p.opaque = true;
        p.pool = Some(self.pool.clone());
        Ok(p)
    }
}

/// `tex`'s slice `slice` copied into a texture the CPU reads (`staging`, made or remade to match) and mapped: its first
/// row, pitch and luma rows. Media Foundation's own way, locking the sample's buffer, took 7 ms a 1080p frame on
/// BEAR-PC; this 0.8 ms.
unsafe fn map_copy(
    device: &ID3D11Device,
    tex: &ID3D11Texture2D,
    slice: u32,
    staging: &mut Option<(ID3D11Texture2D, D3D11_TEXTURE2D_DESC)>,
) -> Result<Mapped, Error> {
    unsafe {
        let mut desc = D3D11_TEXTURE2D_DESC::default();
        tex.GetDesc(&mut desc);
        // the decoder's textures are an array, a frame a slice; the copy is one slice of the same size
        let made = staging.as_ref().is_some_and(|(_, d)| {
            (d.Width, d.Height, d.Format) == (desc.Width, desc.Height, desc.Format)
        });
        if !made {
            let d = D3D11_TEXTURE2D_DESC {
                Width: desc.Width,
                Height: desc.Height,
                MipLevels: 1,
                ArraySize: 1,
                Format: desc.Format,
                SampleDesc: DXGI_SAMPLE_DESC {
                    Count: 1,
                    Quality: 0,
                },
                Usage: D3D11_USAGE_STAGING,
                BindFlags: 0,
                CPUAccessFlags: D3D11_CPU_ACCESS_READ.0 as u32,
                MiscFlags: 0,
            };
            let mut made = None;
            device
                .CreateTexture2D(&d, None, Some(&mut made))
                .map_err(mf)?;
            let made =
                made.ok_or_else(|| err("Media Foundation: no texture to copy a frame into"))?;
            *staging = Some((made, d));
        }
        let staging = staging.as_ref().map(|s| s.0.clone()).unwrap();
        let context = device.GetImmediateContext().map_err(mf)?;
        context.CopySubresourceRegion(&staging, 0, 0, 0, 0, tex, slice, None);
        context.Flush();
        // wait for the copy without holding the device, which the other clips' decoders share
        let mut m = D3D11_MAPPED_SUBRESOURCE::default();
        loop {
            match context.Map(
                &staging,
                0,
                D3D11_MAP_READ,
                D3D11_MAP_FLAG_DO_NOT_WAIT.0 as u32,
                Some(&mut m),
            ) {
                Ok(()) => break,
                Err(e) if e.code() == DXGI_ERROR_WAS_STILL_DRAWING => std::thread::yield_now(),
                Err(e) => return Err(mf(e)),
            }
        }
        Ok(Mapped {
            base: m.pData as *const u8,
            pitch: m.RowPitch as usize,
            rows: desc.Height as usize,
            unmap: Unmap::Texture(context, staging),
        })
    }
}

/// A 4:2:0 frame's planes, readable until dropped: a texture mapped, or a sample's buffer locked.
struct Mapped {
    base: *const u8,
    pitch: usize,
    /// rows of luma; the CbCr rows follow them
    rows: usize,
    unmap: Unmap,
}

enum Unmap {
    Texture(ID3D11DeviceContext, ID3D11Texture2D),
    Buffer2(IMF2DBuffer2),
    Buffer(IMFMediaBuffer),
}

impl Mapped {
    /// A 4:2:0 sample in memory, its rows `row` bytes, locked: a 2D buffer says its pitch, and its length the rows the
    /// decoder allocated.
    fn in_memory(sample: &IMFSample, row: usize) -> Result<Mapped, Error> {
        unsafe {
            let buf = sample.ConvertToContiguousBuffer().map_err(mf)?;
            let (mut scan0, mut pitch, mut start, mut len) =
                (std::ptr::null_mut(), 0i32, std::ptr::null_mut(), 0u32);
            let (len, unmap) = match buf.cast::<IMF2DBuffer2>() {
                Ok(b2) => {
                    b2.Lock2DSize(
                        MF2DBuffer_LockFlags_Read,
                        &mut scan0,
                        &mut pitch,
                        &mut start,
                        &mut len,
                    )
                    .map_err(mf)?;
                    let len = len as usize - scan0.offset_from(start) as usize;
                    (len, Unmap::Buffer2(b2))
                }
                Err(_) => {
                    buf.Lock(&mut scan0, None, Some(&mut len)).map_err(mf)?;
                    pitch = row as i32;
                    (len as usize, Unmap::Buffer(buf))
                }
            };
            let mut m = Mapped {
                base: scan0,
                pitch: pitch.max(0) as usize,
                rows: 0,
                unmap,
            };
            // the luma rows the buffer holds: two thirds of its rows
            m.rows = len / m.pitch.max(1) * 2 / 3;
            if m.pitch == 0 || (m.rows + m.rows.div_ceil(2)) * m.pitch > len {
                return Err(err(format!(
                    "Media Foundation: a 4:2:0 frame of {row} bytes a row in {len} bytes at pitch {pitch}"
                )));
            }
            Ok(m)
        }
    }
}

impl Drop for Mapped {
    fn drop(&mut self) {
        unsafe {
            let _ = match &self.unmap {
                Unmap::Texture(context, staging) => {
                    context.Unmap(staging, 0);
                    Ok(())
                }
                Unmap::Buffer2(b) => b.Unlock2D(),
                Unmap::Buffer(b) => b.Unlock(),
            };
        }
    }
}

impl Decoder for Clip {
    fn timing(&self) -> &Timing {
        &self.timing
    }

    fn frame_bytes(&self) -> u64 {
        let layout = match self.out {
            Out::Rgb32 => Layout::Bgra8,
            Out::Nv12(m) => Layout::Nv12(m),
            Out::Own(layout) => layout,
        };
        layout.bytes(self.size.0, self.size.1) as u64
    }

    fn backend(&self) -> Option<&'static str> {
        self.seat.as_ref().map(|_| "mediafoundation-hw")
    }

    fn on_engine(&self) -> bool {
        self.seat.is_some()
    }

    fn gives_up_on_jumps(&self) -> bool {
        self.seat.is_none()
    }

    fn cancel_with(&mut self, stop: std::sync::Arc<std::sync::atomic::AtomicBool>) {
        self.stop.set(stop);
    }

    fn gives_way(&mut self, way: Way) {
        self.way = Some(way);
    }

    fn frame(&mut self, index: usize) -> Result<Picture, Error> {
        let index = index.min(self.timing.times.len() - 1);
        match self.read(index) {
            Ok(Some(p)) => return Ok(p),
            // given up, not failed: the clip keeps its place on the GPU
            Err(e) if self.seat.is_none() || e.cancelled() => return Err(e),
            // the GPU did not take the clip, or failed on it: on in software, from this frame
            _ => self.leave_gpu()?,
        }
        self.read(index)?
            .ok_or_else(|| err(format!("frame {index}: not decoded")))
    }
}

/// Samples the busy share of the decode engines on the decoders' adapter once a second for [`super::places`], from the
/// system's GPU engine counters (the ones Task Manager shows), so every process decoding on them counts. Without the
/// counters (PDH turned off) nothing is sampled and the places stay at [`super::places::START`], the count before
/// #1656.
fn sample_decoder(luid: (u32, i32)) {
    // instance names read `pid_<pid>_luid_0x<high>_0x<low>_phys_0_eng_<n>_engtype_VideoDecode`; AMD's VCN decodes on
    // engines named VideoCodec
    let adapter = format!("luid_0x{:08x}_0x{:08x}", luid.1 as u32, luid.0);
    let mut query = PDH_HQUERY::default();
    let mut counter = PDH_HCOUNTER::default();
    // SAFETY: the query and counter handles are written by PDH and used only on this thread; the query lives for the
    // process
    unsafe {
        if PdhOpenQueryW(PCWSTR::null(), 0, &mut query) != 0
            || PdhAddEnglishCounterW(
                query,
                w!("\\GPU Engine(*engtype_Video*)\\Utilization Percentage"),
                0,
                &mut counter,
            ) != 0
        {
            return;
        }
        // a utilization is a rate between two collections
        PdhCollectQueryData(query);
    }
    let mut items = Vec::<u64>::new();
    loop {
        std::thread::sleep(std::time::Duration::from_secs(1));
        // SAFETY: as above
        if unsafe { PdhCollectQueryData(query) } != 0 {
            continue;
        }
        if let Some(share) = decoder_share(counter, &adapter, &mut items) {
            super::places::places().busy(share);
        }
    }
}

/// The decode engines' busy share on one adapter, 0 to 1: each engine's utilization summed over the processes using
/// it, averaged over the engines (a GPU with two decoders is half busy with one saturated).
fn decoder_share(counter: PDH_HCOUNTER, adapter: &str, items: &mut Vec<u64>) -> Option<f64> {
    let (mut size, mut count) = (0u32, 0u32);
    // SAFETY: asked first for the size, then into a buffer of at least that many bytes, 8-byte aligned for the items;
    // the names the items point to lie in the same buffer, read before it is reused
    let entries = unsafe {
        let first =
            PdhGetFormattedCounterArrayW(counter, PDH_FMT_DOUBLE, &mut size, &mut count, None);
        if first != PDH_MORE_DATA {
            return None;
        }
        items.clear();
        items.resize((size as usize).div_ceil(8), 0);
        let buffer = items.as_mut_ptr().cast::<PDH_FMT_COUNTERVALUE_ITEM_W>();
        if PdhGetFormattedCounterArrayW(
            counter,
            PDH_FMT_DOUBLE,
            &mut size,
            &mut count,
            Some(buffer),
        ) != 0
        {
            return None;
        }
        std::slice::from_raw_parts(buffer, count as usize)
    };
    let mut engines = Vec::<(u32, f64)>::new();
    for item in entries {
        // SAFETY: PDH wrote a terminated name for each item
        // the LUID's hex digits are matched whatever their case
        let Ok(name) = (unsafe { item.szName.to_string() }).map(|n| n.to_ascii_lowercase()) else {
            continue;
        };
        if !name.contains(adapter)
            || !(name.ends_with("engtype_videodecode") || name.ends_with("engtype_videocodec"))
        {
            continue;
        }
        // PDH_CSTATUS_VALID_DATA or PDH_CSTATUS_NEW_DATA
        if item.FmtValue.CStatus > 1 {
            continue;
        }
        let Some(engine) = name
            .split("_eng_")
            .nth(1)
            .and_then(|rest| rest.split('_').next())
            .and_then(|n| n.parse::<u32>().ok())
        else {
            continue;
        };
        // SAFETY: asked for as a double
        let value = unsafe { item.FmtValue.Anonymous.doubleValue };
        match engines.iter_mut().find(|(e, _)| *e == engine) {
            Some((_, sum)) => *sum += value,
            None => engines.push((engine, value)),
        }
    }
    if engines.is_empty() {
        return None;
    }
    let mean = engines.iter().map(|(_, v)| v.min(100.0)).sum::<f64>() / engines.len() as f64;
    Some(mean / 100.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A jump forward starts at a key frame on its way when that leaves enough frames out, and never at one it is past.
    #[test]
    fn a_jump_past_a_key_frame_starts_there() {
        let keys = [0, 30, 60, 90];
        assert!(reads_on(5, 5, &keys));
        assert!(reads_on(5, 29, &keys));
        assert!(!reads_on(2, 34, &keys));
        // the key frame is nearly reached: a seek would save nothing
        assert!(reads_on(28, 31, &keys));
        assert!(reads_on(30, 59, &keys));
        // back, and too far with no key frame between
        assert!(!reads_on(31, 30, &keys));
        assert!(!reads_on(1, 200, &[0]));
        assert!(reads_on(3, 9, &[]));
    }

    /// A 1080p H.264 clip is stored 1088 rows tall; the decoder says so only when the first frame is read, by changing
    /// the type. Every frame, the first and later ones, shows 1080 rows of the picture, with none of the 8 padding rows.
    #[test]
    fn a_1080p_clip_shows_1080_rows_after_the_type_changes() {
        let dir = std::env::temp_dir().join(format!("moga-mf-1088-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("1080.mp4");
        // white over the whole picture: any padding row read as picture shows as a dark stripe at the bottom
        let made =
            std::process::Command::new(std::env::var("FFMPEG").unwrap_or_else(|_| "ffmpeg".into()))
                .args([
                    "-v",
                    "error",
                    "-y",
                    "-f",
                    "lavfi",
                    "-i",
                    "color=white:s=1920x1080:r=30:d=1",
                ])
                .args([
                    "-c:v",
                    "libx264",
                    "-pix_fmt",
                    "yuv420p",
                    "-color_range",
                    "tv",
                ])
                .args([
                    "-colorspace",
                    "bt709",
                    "-color_primaries",
                    "bt709",
                    "-color_trc",
                    "bt709",
                ])
                .arg(&path)
                .status()
                .expect("ffmpeg makes the test clip");
        assert!(made.success());
        let mut clip = MediaFoundation.open_clip(&path, None).unwrap();
        for i in [0, 1, 2, 15, 29] {
            let p = clip.frame(i).unwrap();
            assert_eq!((p.width, p.height), (1920, 1080), "frame {i}");
            if let Layout::Nv12(_) = p.layout {
                let px = p.packed();
                let bottom = &px[1920 * 1079..1920 * 1080];
                assert!(
                    bottom.iter().all(|&y| y > 200),
                    "frame {i}: the last row is not the picture's"
                );
            }
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Makes a 320 × 180 test clip with ffmpeg.
    fn clip(dir: &Path, name: &str, filter: &str, codec: &[&str]) -> std::path::PathBuf {
        let path = dir.join(name);
        let made =
            std::process::Command::new(std::env::var("FFMPEG").unwrap_or_else(|_| "ffmpeg".into()))
                .args(["-v", "error", "-y", "-f", "lavfi", "-i"])
                .arg("testsrc2=s=320x180:r=30:d=0.5")
                .args(["-vf", filter])
                .args(codec)
                .arg(&path)
                .status()
                .expect("ffmpeg makes the test clip");
        assert!(made.success());
        path
    }

    /// A PQ AV1 clip (10 bits; Windows' AV1 decoder comes with the system, HEVC's does not) comes as its decoder's P010
    /// with its tags and its MaxCLL, which only its decoder says; a P3 H.264 one (8 bits) as its decoder's NV12 with
    /// its tags, on the GPU and in software alike; an SDR one as before.
    #[test]
    fn a_clip_in_its_own_colour_keeps_its_tags_and_light() {
        let dir = std::env::temp_dir().join(format!("moga-mf-tags-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let tags = |p: &str, t: &str, m: &str| {
            format!("setparams=color_primaries={p}:color_trc={t}:colorspace={m}:range=tv")
        };
        let pq = clip(
            &dir,
            "pq.mp4",
            &format!(
                "format=yuv420p10le,{}",
                tags("bt2020", "smpte2084", "bt2020nc")
            ),
            &[
                "-c:v",
                "libsvtav1",
                "-svtav1-params",
                "enable-hdr=1:content-light=4000,400:color-primaries=9:transfer-characteristics=16:matrix-coefficients=9",
            ],
        );
        let p3 = clip(
            &dir,
            "p3.mp4",
            &format!("format=yuv420p,{}", tags("smpte432", "bt709", "bt709")),
            &["-c:v", "libx264"],
        );
        let sdr = clip(
            &dir,
            "sdr.mp4",
            &format!("format=yuv420p,{}", tags("bt709", "bt709", "bt709")),
            &["-c:v", "libx264"],
        );
        let frame = |path: &Path, on_gpu: bool| {
            let mut clip = open_video(path, None, on_gpu, Start::Asks).unwrap();
            let p = clip.frame(3).unwrap();
            (clip.backend(), p)
        };
        let (pq, p3, sdr) = (frame(&pq, true), frame(&p3, true), frame(&sdr, true));
        let p3_sw = frame(&dir.join("p3.mp4"), false);
        let _ = std::fs::remove_dir_all(&dir);
        if pq.0 == Some("ffmpeg") {
            eprintln!("no AV1 decoder on this computer: ffmpeg decoded the PQ clip");
        } else {
            let p = pq.1;
            assert_eq!(
                (p.layout, p.width, p.height),
                (Layout::yuv420(YuvMatrix::Bt2020, true, false), 320, 180)
            );
            assert_eq!(
                (p.colour.primaries, p.colour.transfer, p.colour.peak),
                (Primaries::Bt2020, Transfer::Pq, 4000)
            );
        }
        for (p3, how) in [(p3, "gpu"), (p3_sw, "software")] {
            let p = p3.1;
            assert_eq!(
                (p.layout, p.width, p.height),
                (Layout::Nv12(YuvMatrix::Bt709), 320, 180),
                "{how}"
            );
            assert_eq!(
                (p.colour.primaries, p.colour.transfer),
                (Primaries::DisplayP3, Transfer::Srgb),
                "{how}"
            );
            // the H.264 decoder's NV12, not the video processor's P010 (whose chroma came out zero): the first of
            // testsrc2's colour bars is not grey
            let rgba = crate::yuv::rgba16(p.layout.yuv().unwrap(), (320, 180), &p.packed());
            let px = &rgba[(90 * 320 + 20) * 8..];
            let [r, g, b] = std::array::from_fn(|k| u16::from_le_bytes([px[k * 2], px[k * 2 + 1]]));
            assert!(
                r.abs_diff(g) > 1000 || g.abs_diff(b) > 1000,
                "{how}: {r} {g} {b}"
            );
        }
        assert_eq!(sdr.1.layout, Layout::Nv12(YuvMatrix::Bt709));
        assert!(sdr.1.colour.is_srgb());
    }

    #[test]
    fn an_nv12_type_shows_its_aperture_and_rgb32_its_whole_frame() {
        start().unwrap();
        let t = unsafe { MFCreateMediaType() }.unwrap();
        unsafe { t.SetUINT64(&MF_MT_FRAME_SIZE, (1920u64 << 32) | 1088) }.unwrap();
        let mut area = [0u8; 16];
        area[8..12].copy_from_slice(&1920i32.to_le_bytes());
        area[12..16].copy_from_slice(&1080i32.to_le_bytes());
        unsafe { t.SetBlob(&MF_MT_MINIMUM_DISPLAY_APERTURE, &area) }.unwrap();
        assert_eq!(shown_size(&t, true).unwrap(), (1920, 1080));
        assert_eq!(shown_size(&t, false).unwrap(), (1920, 1088));
    }

    /// ffmpeg's moving test picture as an H.264 clip of this size and length, in a folder of its own.
    fn test_clip(
        name: &str,
        size: &str,
        seconds: &str,
    ) -> (std::path::PathBuf, std::path::PathBuf) {
        let dir = std::env::temp_dir().join(format!("moga-mf-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(format!("{name}.mp4"));
        let made =
            std::process::Command::new(std::env::var("FFMPEG").unwrap_or_else(|_| "ffmpeg".into()))
                .args(["-v", "error", "-y", "-f", "lavfi", "-i"])
                .arg(format!("testsrc2=s={size}:r=30:d={seconds}"))
                .args(["-c:v", "libx264", "-preset", "ultrafast", "-g", "30"])
                .args(["-pix_fmt", "yuv420p", "-color_range", "tv"])
                .arg(&path)
                .status()
                .expect("ffmpeg makes the test clip");
        assert!(made.success());
        (dir, path)
    }

    /// Whether the process's GPU has an H.264 decoder for NV12 frames of this size.
    fn decodes_h264(w: u32, h: u32) -> bool {
        use windows::Win32::Graphics::Direct3D11::{
            D3D11_DECODER_PROFILE_H264_VLD_NOFGT, D3D11_VIDEO_DECODER_DESC, ID3D11VideoDevice,
        };
        use windows::Win32::Graphics::Dxgi::Common::DXGI_FORMAT_NV12;
        start().unwrap();
        let Some(g) = gpu() else { return false };
        let Ok(video) = g.device.cast::<ID3D11VideoDevice>() else {
            return false;
        };
        let desc = D3D11_VIDEO_DECODER_DESC {
            Guid: D3D11_DECODER_PROFILE_H264_VLD_NOFGT,
            SampleWidth: w,
            SampleHeight: h,
            OutputFormat: DXGI_FORMAT_NV12,
        };
        unsafe { video.GetVideoDecoderConfigCount(&desc) }.is_ok_and(|n| n > 0)
    }

    fn psnr(a: &[u8], b: &[u8]) -> f64 {
        assert_eq!(a.len(), b.len());
        let se: f64 = a
            .iter()
            .zip(b)
            .map(|(&x, &y)| (x as f64 - y as f64).powi(2))
            .sum();
        let mse = se / a.len() as f64;
        if mse == 0.0 {
            f64::INFINITY
        } else {
            10.0 * (255.0 * 255.0 / mse).log10()
        }
    }

    /// Where the GPU has an H.264 decoder, a clip decodes on its video engine (every frame from a texture the decoder
    /// wrote, or it would have left for software) and shows the frames software decodes, playing on and seeking.
    #[test]
    fn a_clip_decodes_on_the_gpus_video_engine_where_it_has_one() {
        let (dir, path) = test_clip("gpu", "1280x720", "2");
        let on_gpu = decodes_h264(1280, 720);
        let mut hw = open_video(&path, None, true, Start::Asks).unwrap();
        let mut sw = open_video(&path, None, false, Start::Asks).unwrap();
        assert_eq!(sw.backend(), None);
        assert_eq!(hw.backend(), on_gpu.then_some("mediafoundation-hw"));
        for i in [0, 1, 2, 45, 10, 59, 0] {
            let (a, b) = (hw.frame(i).unwrap(), sw.frame(i).unwrap());
            assert_eq!((a.width, a.height, a.layout), (b.width, b.height, b.layout));
            let db = psnr(&a.packed(), &b.packed());
            assert!(db > 50.0, "frame {i}: {db:.1} dB");
        }
        assert_eq!(
            hw.backend(),
            on_gpu.then_some("mediafoundation-hw"),
            "still on the GPU after the seeks"
        );
        drop((hw, sw));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// In an open GOP the frames shown just before a key frame are decoded after it and need the frames before it: a jump
    /// to one shows it, not the key frame. Each frame's Y′ is 16 + 5 × its number. H.264 is decoded on every Windows; HEVC,
    /// where this is x265's default, needs an extension, and without it is ffmpeg's to decode.
    #[test]
    fn a_jump_to_the_last_frame_before_an_open_gop_shows_it() {
        let dir = std::env::temp_dir().join(format!("moga-mf-open-gop-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let gop = "keyint=12:min-keyint=12:scenecut=0:bframes=2:b-adapt=0:open-gop=1";
        for (codec, option, more) in [
            ("libx264", "-x264-params", ""),
            ("libx265", "-x265-params", ":log-level=error:pools=1"),
        ] {
            let path = dir.join(format!("{codec}.mp4"));
            let made =
                std::process::Command::new(std::env::var("FFMPEG").unwrap_or("ffmpeg".into()))
                    .args(["-v", "error", "-y", "-f", "lavfi", "-i"])
                    .arg("nullsrc=s=320x192:r=30:d=1.4,geq=lum=16+N*5:cb=128:cr=128,format=yuv420p")
                    .args(["-c:v", codec, option, &format!("{gop}{more}")])
                    .args(["-crf", "4", "-color_range", "tv"])
                    .arg(&path)
                    .status()
                    .expect("ffmpeg makes the test clip");
            assert!(made.success());
            for on_gpu in [true, false] {
                let mut clip = open_video(&path, None, on_gpu, Start::Asks).unwrap();
                for i in [41, 35, 24, 23, 12, 11, 10, 0] {
                    let y = clip.frame(i).unwrap().packed()[0];
                    assert!(
                        y.abs_diff(16 + i as u8 * 5) <= 2,
                        "{codec}, on the GPU {on_gpu}: frame {i} came back as Y′ {y}"
                    );
                }
            }
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A frame given up for a jump is no failure of the GPU's: the clip stays on it and shows the right frames after.
    #[test]
    fn a_clip_given_up_mid_decode_stays_on_the_gpu() {
        use std::sync::atomic::{AtomicBool, Ordering};
        if !decodes_h264(1280, 720) {
            eprintln!("no H.264 decoder on this GPU: nothing to stay on");
            return;
        }
        let (dir, path) = test_clip("given-up", "1280x720", "2");
        let mut hw = open_video(&path, None, true, Start::Asks).unwrap();
        let mut sw = open_video(&path, None, false, Start::Asks).unwrap();
        let stop = std::sync::Arc::new(AtomicBool::new(false));
        hw.cancel_with(stop.clone());
        hw.frame(5).unwrap();
        for i in [40, 6, 59, 10] {
            stop.store(true, Ordering::Relaxed);
            assert!(hw.frame(i).err().is_some_and(|e| e.cancelled()));
            assert_eq!(hw.backend(), Some("mediafoundation-hw"), "given up at {i}");
            stop.store(false, Ordering::Relaxed);
            let (a, b) = (hw.frame(i).unwrap(), sw.frame(i).unwrap());
            let db = psnr(&a.packed(), &b.packed());
            assert!(db > 50.0, "frame {i}: {db:.1} dB");
            assert_eq!(hw.backend(), Some("mediafoundation-hw"), "after {i}");
        }
        drop((hw, sw));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A clip larger than the GPU's H.264 decoder takes (5120×2880; NVIDIA's, Intel's and AMD's stop at 4096) leaves the
    /// GPU at its first frame and decodes in software, the frames software decodes.
    #[test]
    fn a_clip_the_gpu_does_not_take_decodes_in_software() {
        if decodes_h264(5120, 2880) {
            eprintln!("this GPU decodes 5120×2880 H.264: nothing to fall back from");
            return;
        }
        let (dir, path) = test_clip("5k", "5120x2880", "0.5");
        let mut hw = open_video(&path, None, true, Start::Asks).unwrap();
        let mut sw = open_video(&path, None, false, Start::Asks).unwrap();
        for i in [0, 1, 9, 3] {
            let (a, b) = (hw.frame(i).unwrap(), sw.frame(i).unwrap());
            assert_eq!((a.width, a.height), (5120, 2880), "frame {i}");
            assert_eq!(a.layout, b.layout);
            let db = psnr(&a.packed(), &b.packed());
            assert!(db > 50.0, "frame {i}: {db:.1} dB");
        }
        assert_eq!(hw.backend(), None);
        drop((hw, sw));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
