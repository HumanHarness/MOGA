//! Planes handed to Media Foundation's encoder on the GPU (Windows): no copy back to memory, and none up again.
//!
//! The planes a frame is converted into are D3D11 textures of the decoders' device (`crate::media::windows::device`),
//! shared through NT handles and opened by wgpu's device, Vulkan or D3D12 (`crate::windows_surface::import_texture`), as a
//! decoded frame is, the other way. Once the GPU has written them, a compute shader on the D3D11 device packs them into
//! an NV12 (or P010) texture from Media Foundation's sample allocator, and that sample goes to the sink writer, whose
//! hardware MFT reads it where it lies through the same DXGI device manager.
//!
//! Two plain textures rather than one NV12 texture opened by wgpu: Vulkan's import of a D3D11 NV12 texture makes a
//! two-plane image of the driver's own layout (#1403), and NV12 is a render target in wgpu only on D3D12. The pack is
//! a copy at plane depth, so the encoder gets the same bytes it got read back.
//!
//! Frames go through [`SLOTS`] pairs of planes in flight, as [`super::readback`]'s copies do: the GPU draws and
//! converts the next frames while the oldest is packed and encoded, and the thread waits on the GPU only for the
//! oldest. Each side waits for the other on the CPU: the pack starts once wgpu's submission that wrote the planes is
//! done, and wgpu is lent a pair again only once the D3D11 fence says its last pack has read it.

use std::collections::VecDeque;

use windows::Win32::Foundation::{CloseHandle, HANDLE, WAIT_OBJECT_0};
use windows::Win32::Graphics::Direct3D::Fxc::D3DCompile;
use windows::Win32::Graphics::Direct3D::{
    D3D_SRV_DIMENSION_TEXTURE2D as D3D11_SRV_DIMENSION_TEXTURE2D, ID3DBlob,
};
use windows::Win32::Graphics::Direct3D11::{
    D3D11_BIND_RENDER_TARGET, D3D11_BIND_SHADER_RESOURCE, D3D11_BIND_UNORDERED_ACCESS,
    D3D11_FENCE_FLAG_NONE, D3D11_FORMAT_SUPPORT_TYPED_UNORDERED_ACCESS_VIEW,
    D3D11_SHADER_RESOURCE_VIEW_DESC, D3D11_SHADER_RESOURCE_VIEW_DESC_0, D3D11_TEX2D_ARRAY_UAV1,
    D3D11_TEX2D_SRV, D3D11_TEXTURE2D_DESC, D3D11_UAV_DIMENSION_TEXTURE2DARRAY,
    D3D11_UNORDERED_ACCESS_VIEW_DESC1, D3D11_UNORDERED_ACCESS_VIEW_DESC1_0, D3D11_USAGE_DEFAULT,
    ID3D11ComputeShader, ID3D11Device, ID3D11Device3, ID3D11Device5, ID3D11DeviceContext4,
    ID3D11Fence, ID3D11ShaderResourceView, ID3D11Texture2D, ID3D11UnorderedAccessView,
    ID3D11UnorderedAccessView1,
};
use windows::Win32::Graphics::Dxgi::Common::{
    DXGI_FORMAT, DXGI_FORMAT_NV12, DXGI_FORMAT_P010, DXGI_FORMAT_R8_UNORM, DXGI_FORMAT_R8G8_UNORM,
    DXGI_FORMAT_R16_UNORM, DXGI_FORMAT_R16G16_UNORM,
};
use windows::Win32::Graphics::Dxgi::{
    DXGI_SHARED_RESOURCE_READ, DXGI_SHARED_RESOURCE_WRITE, IDXGIResource1,
};
use windows::Win32::Media::MediaFoundation::{
    IMF2DBuffer, IMFDXGIBuffer, IMFDXGIDeviceManager, IMFMediaType, IMFSample,
    IMFVideoSampleAllocatorCallback, IMFVideoSampleAllocatorEx, IMFVideoSampleAllocatorNotify,
    IMFVideoSampleAllocatorNotify_Impl, MF_E_SAMPLEALLOCATOR_EMPTY, MF_SA_D3D11_BINDFLAGS,
    MF_SA_D3D11_USAGE, MFCreateAttributes, MFCreateVideoSampleAllocatorEx,
};
use windows::Win32::System::Threading::{CreateEventW, SetEvent, WaitForSingleObject};
use windows::core::{Interface, PCWSTR, implement};

use super::{Layout, Planes};
use crate::media::windows::{Held, texture};

/// Frames in flight between the GPU and the encoder, as [`super::readback::SLOTS`].
pub const SLOTS: usize = 3;
/// The encoder's input surfaces at most: the frames it may hold while it encodes (its lookahead and reordering).
const SAMPLES: u32 = 8;
/// How long a GPU or the encoder may take on one frame before the export fails instead of hanging.
const TIMEOUT_MS: u32 = 5000;

fn failed(what: &str) -> impl Fn(windows::core::Error) -> String + '_ {
    move |e| format!("D3D11: {what}: {e}")
}

/// A handle (an event's, a shared texture's), closed when dropped.
struct Owned(HANDLE);

impl Drop for Owned {
    fn drop(&mut self) {
        // SAFETY: the handle is this value's own
        unsafe {
            let _ = CloseHandle(self.0);
        }
    }
}

/// An event, closed when dropped.
struct Event(Owned);

impl Event {
    fn new() -> Result<Self, String> {
        // SAFETY: an unnamed auto-reset event, owned here
        unsafe { CreateEventW(None, false, false, PCWSTR::null()) }
            .map(|h| Self(Owned(h)))
            .map_err(failed("an event"))
    }

    fn wait(&self, what: &str) -> Result<(), String> {
        // SAFETY: the event is open while `self` is
        if unsafe { WaitForSingleObject(self.0.0, TIMEOUT_MS) } != WAIT_OBJECT_0 {
            return Err(format!("{what} took over {TIMEOUT_MS} ms"));
        }
        Ok(())
    }
}

/// Told by the sample allocator each time the encoder lets a sample go: sets the event [`GpuPlanes::sample`] waits on
/// when every sample is held.
#[implement(IMFVideoSampleAllocatorNotify)]
struct Returned(HANDLE);

impl IMFVideoSampleAllocatorNotify_Impl for Returned_Impl {
    fn NotifyRelease(&self) -> windows::core::Result<()> {
        // SAFETY: the event outlives the allocator's callback, which is cleared before it is closed
        unsafe { SetEvent(self.0) }
    }
}

/// One pair of planes: textures of the D3D11 device, shared with wgpu's.
struct Slot {
    /// Y′ and CbCr on the D3D11 device, read by the pack
    srv: [ID3D11ShaderResourceView; 2],
    /// the same opened by wgpu, written by the conversion
    wgpu: [wgpu::Texture; 2],
    /// the NT handles wgpu opened them by, closed with the slot
    _handles: [Owned; 2],
    /// the D3D11 fence's value once this slot's last pack has read it
    read: u64,
}

/// The planes of an export lent to wgpu and handed to the encoder on the GPU.
pub struct GpuPlanes {
    device: wgpu::Device,
    queue: wgpu::Queue,
    d3d: ID3D11Device,
    context: ID3D11DeviceContext4,
    shader: ID3D11ComputeShader,
    fence: ID3D11Fence,
    fenced: u64,
    /// set by the fence, for a slot whose pack is not done when it is lent again
    packed: Event,
    allocator: IMFVideoSampleAllocatorEx,
    /// set by [`Returned`]
    returned: Event,
    /// the views that write the allocator's textures' planes, by texture and array slice: it hands the same few round
    views: Vec<(ID3D11Texture2D, u32, [ID3D11UnorderedAccessView; 2])>,
    slots: Vec<Slot>,
    free: Vec<usize>,
    lent: Option<usize>,
    /// frames converted, oldest first: their number, their slot and the submission that wrote it
    flight: VecDeque<(u64, usize, wgpu::SubmissionIndex)>,
    size: (u32, u32),
}

/// The planes' formats on the D3D11 side, and the encoder's input format.
fn formats(layout: Layout) -> Option<([DXGI_FORMAT; 2], DXGI_FORMAT)> {
    match layout {
        Layout::Nv12 => Some((
            [DXGI_FORMAT_R8_UNORM, DXGI_FORMAT_R8G8_UNORM],
            DXGI_FORMAT_NV12,
        )),
        Layout::P010 => Some((
            [DXGI_FORMAT_R16_UNORM, DXGI_FORMAT_R16G16_UNORM],
            DXGI_FORMAT_P010,
        )),
        Layout::P210 | Layout::Rgba16 => None,
    }
}

/// The decoders' device and its manager when an export can hand its frames over there: wgpu's `device` on the same
/// GPU, the encoder's input format writable by a compute shader, and the export not told otherwise
/// (`MOGA_ZERO_COPY=off`, which reads the planes back, as before).
pub fn available(
    device: &wgpu::Device,
    layout: Layout,
) -> Option<(ID3D11Device, IMFDXGIDeviceManager)> {
    let off = std::env::var("MOGA_ZERO_COPY")
        .is_ok_and(|v| matches!(v.to_ascii_lowercase().as_str(), "off" | "none" | "0" | "no"));
    if off || !crate::windows_surface::on_decoders_gpu(device) {
        return None;
    }
    let (_, input) = formats(layout)?;
    let (d3d, manager) = crate::media::windows::device()?;
    // SAFETY: a query of the device's format support
    let support = unsafe { d3d.CheckFormatSupport(input) }.ok()?;
    (support & D3D11_FORMAT_SUPPORT_TYPED_UNORDERED_ACCESS_VIEW.0 as u32 != 0)
        .then_some((d3d, manager))
}

/// The shader that packs the two planes into the encoder's texture, compiled once a device.
fn packer(d3d: &ID3D11Device) -> Result<ID3D11ComputeShader, String> {
    // The planes as wgpu wrote them, into one array slice of the allocator's texture, plane by plane: unorm in and
    // out at the same depth, so every code value comes through as it is
    const HLSL: &str = "Texture2D<float> Ys : register(t0);
Texture2D<float2> UVs : register(t1);
RWTexture2DArray<unorm float> Y : register(u0);
RWTexture2DArray<unorm float2> UV : register(u1);
[numthreads(8, 8, 1)]
void main(uint3 id : SV_DispatchThreadID) {
    uint w, h, n;
    Y.GetDimensions(w, h, n);
    if (id.x < w && id.y < h) Y[uint3(id.xy, 0)] = Ys.Load(int3(id.xy, 0));
    UV.GetDimensions(w, h, n);
    if (id.x < w && id.y < h) UV[uint3(id.xy, 0)] = UVs.Load(int3(id.xy, 0));
}
";
    // SAFETY: the blob is the compiled shader, read while held
    unsafe {
        let mut blob = None::<ID3DBlob>;
        D3DCompile(
            HLSL.as_ptr().cast(),
            HLSL.len(),
            windows::core::s!("pack"),
            None,
            None,
            windows::core::s!("main"),
            windows::core::s!("cs_5_0"),
            0,
            0,
            &mut blob,
            None,
        )
        .map_err(failed("the pack shader"))?;
        let blob = blob.ok_or("D3D11: the pack shader did not compile")?;
        let code =
            std::slice::from_raw_parts(blob.GetBufferPointer() as *const u8, blob.GetBufferSize());
        let mut shader = None;
        d3d.CreateComputeShader(code, None, Some(&mut shader))
            .map_err(failed("the pack shader"))?;
        shader.ok_or_else(|| "D3D11: no pack shader".into())
    }
}

impl GpuPlanes {
    /// Planes for frames of `w` × `h` in `layout`, written by wgpu as `usage` says, handed to the encoder whose input
    /// is `input` through `manager` (the one the sink writer was given) on `d3d` ([`available`]).
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        d3d: &ID3D11Device,
        manager: &IMFDXGIDeviceManager,
        input: &IMFMediaType,
        layout: Layout,
        (w, h): (u32, u32),
        usage: wgpu::TextureUsages,
    ) -> Result<Self, String> {
        let (plane_formats, _) = formats(layout).ok_or("no GPU input for this layout")?;
        let (cw, ch) = layout.chroma(w, h);
        let (yf, uvf) = layout.formats();
        // the binds wgpu writes the planes by, as its import describes them, and the pack's reading
        let bind = D3D11_BIND_SHADER_RESOURCE.0 as u32
            | if usage.contains(wgpu::TextureUsages::STORAGE_BINDING) {
                D3D11_BIND_UNORDERED_ACCESS.0 as u32
            } else {
                D3D11_BIND_RENDER_TARGET.0 as u32
            };
        let mut slots = Vec::with_capacity(SLOTS);
        for _ in 0..SLOTS {
            let mut srv = Vec::with_capacity(2);
            let mut opened = Vec::with_capacity(2);
            let mut handles = Vec::with_capacity(2);
            for (size, dxgi, format) in [
                ((w, h), plane_formats[0], yf),
                ((cw, ch), plane_formats[1], uvf),
            ] {
                let t = texture(d3d, size, dxgi, bind, true).map_err(|e| e.to_string())?;
                // SAFETY: the texture is this device's own, shared for reading and writing
                let handle = unsafe {
                    t.cast::<IDXGIResource1>()
                        .map_err(failed("a plane"))?
                        .CreateSharedHandle(
                            None,
                            (DXGI_SHARED_RESOURCE_READ | DXGI_SHARED_RESOURCE_WRITE).0,
                            PCWSTR::null(),
                        )
                        .map_err(failed("a plane's handle"))?
                };
                let handle = Owned(handle);
                // SAFETY: the handle is open (closed with the slot), its texture `format` at `size`, one level, bound
                // for what `usage` asks
                let imported = unsafe {
                    crate::windows_surface::import_texture(
                        device,
                        handle.0,
                        format,
                        size,
                        usage,
                        "moga-gpu encoder plane",
                    )
                };
                let imported = imported.ok_or("wgpu could not open the encoder's planes")?;
                opened.push(imported);
                handles.push(handle);
                let d = D3D11_SHADER_RESOURCE_VIEW_DESC {
                    Format: dxgi,
                    ViewDimension: D3D11_SRV_DIMENSION_TEXTURE2D,
                    Anonymous: D3D11_SHADER_RESOURCE_VIEW_DESC_0 {
                        Texture2D: D3D11_TEX2D_SRV {
                            MostDetailedMip: 0,
                            MipLevels: 1,
                        },
                    },
                };
                let mut v = None;
                // SAFETY: a view of the texture just made
                unsafe { d3d.CreateShaderResourceView(&t, Some(&d), Some(&mut v)) }
                    .map_err(failed("a plane's view"))?;
                srv.push(v.ok_or("D3D11: no view of a plane")?);
            }
            let [y, uv]: [wgpu::Texture; 2] = opened.try_into().map_err(|_| "two planes")?;
            let [sy, suv]: [ID3D11ShaderResourceView; 2] =
                srv.try_into().map_err(|_| "two planes")?;
            let handles: [Owned; 2] = handles.try_into().map_err(|_| "two planes")?;
            slots.push(Slot {
                srv: [sy, suv],
                wgpu: [y, uv],
                _handles: handles,
                read: 0,
            });
        }
        // SAFETY: the allocator, its callback and the fence are made on, and only used with, this device
        unsafe {
            let mut raw = std::ptr::null_mut();
            MFCreateVideoSampleAllocatorEx(&IMFVideoSampleAllocatorEx::IID, &mut raw)
                .map_err(failed("the sample allocator"))?;
            let allocator = IMFVideoSampleAllocatorEx::from_raw(raw);
            allocator
                .SetDirectXManager(manager)
                .map_err(failed("the sample allocator"))?;
            let mut attrs = None;
            MFCreateAttributes(&mut attrs, 2).map_err(failed("the sample allocator"))?;
            let attrs = attrs.ok_or("Media Foundation: no attributes")?;
            // written by the pack, read by the encoder
            attrs
                .SetUINT32(
                    &MF_SA_D3D11_BINDFLAGS,
                    (D3D11_BIND_UNORDERED_ACCESS.0 | D3D11_BIND_SHADER_RESOURCE.0) as u32,
                )
                .map_err(failed("the sample allocator"))?;
            attrs
                .SetUINT32(&MF_SA_D3D11_USAGE, D3D11_USAGE_DEFAULT.0 as u32)
                .map_err(failed("the sample allocator"))?;
            allocator
                .InitializeSampleAllocatorEx(SLOTS as u32, SAMPLES, &attrs, input)
                .map_err(failed("the encoder's input surfaces"))?;
            let returned = Event::new()?;
            let notify: IMFVideoSampleAllocatorNotify = Returned(returned.0.0).into();
            allocator
                .cast::<IMFVideoSampleAllocatorCallback>()
                .map_err(failed("the sample allocator"))?
                .SetCallback(&notify)
                .map_err(failed("the sample allocator"))?;
            let mut fence = None::<ID3D11Fence>;
            d3d.cast::<ID3D11Device5>()
                .map_err(failed("a fence"))?
                .CreateFence(0, D3D11_FENCE_FLAG_NONE, &mut fence)
                .map_err(failed("a fence"))?;
            let context = d3d
                .GetImmediateContext()
                .map_err(failed("the context"))?
                .cast::<ID3D11DeviceContext4>()
                .map_err(failed("the context"))?;
            Ok(Self {
                device: device.clone(),
                queue: queue.clone(),
                d3d: d3d.clone(),
                context,
                shader: packer(d3d)?,
                fence: fence.ok_or("D3D11: no fence")?,
                fenced: 0,
                packed: Event::new()?,
                allocator,
                returned,
                views: Vec::new(),
                free: (0..slots.len()).rev().collect(),
                slots,
                lent: None,
                flight: VecDeque::new(),
                size: (w, h),
            })
        }
    }

    /// The planes to convert the next frame into; when every pair is in flight, the oldest frame is encoded first
    /// (`take`, as [`Self::pop`]).
    pub fn planes(
        &mut self,
        take: impl FnOnce(u64, IMFSample) -> Result<(), String>,
    ) -> Result<Planes, String> {
        if self.free.is_empty() {
            self.pop(take)?;
        }
        let i = self.free.pop().ok_or("no planes free")?;
        // the pack that last read these planes must be done before wgpu writes them again
        let read = self.slots[i].read;
        // SAFETY: the fence and the event are this export's own
        unsafe {
            if self.fence.GetCompletedValue() < read {
                self.fence
                    .SetEventOnCompletion(read, self.packed.0.0)
                    .map_err(failed("the fence"))?;
                self.packed.wait("packing a frame for the encoder")?;
            }
        }
        self.lent = Some(i);
        let [y, uv] = &self.slots[i].wgpu;
        Ok(Planes {
            y: y.create_view(&Default::default()),
            uv: Some(uv.create_view(&Default::default())),
        })
    }

    /// The planes last lent are converted (on wgpu's queue) as frame `n`.
    pub fn push(&mut self, n: u64) -> Result<(), String> {
        let i = self.lent.take().ok_or("no planes lent")?;
        // the submission behind every one before it: the conversion just submitted
        let index = crate::gpu::taken(
            &self.queue,
            self.queue.submit(std::iter::empty()),
            &format!("frame {n}'s conversion"),
        )?;
        self.flight.push_back((n, i, index));
        Ok(())
    }

    /// The oldest frame in flight, waited for, packed into a sample of the encoder's and handed to `take` (its number
    /// and the sample, without times); false when none is.
    pub fn pop(
        &mut self,
        take: impl FnOnce(u64, IMFSample) -> Result<(), String>,
    ) -> Result<bool, String> {
        let Some((n, i, index)) = self.flight.pop_front() else {
            return Ok(false);
        };
        // a GPU that never finishes fails the export instead of hanging it
        crate::gpu::wait(
            &self.device,
            &self.queue,
            wgpu::PollType::Wait {
                submission_index: Some(index),
                timeout: Some(std::time::Duration::from_millis(TIMEOUT_MS as u64)),
            },
        )
        .map_err(|e| format!("frame {n}: the GPU did not finish converting it: {e}"))?;
        let sample = self.sample(n)?;
        let (texture, slice) = texture_of(&sample)?;
        let views = self.views_of(&texture, slice)?;
        // SAFETY: the device is held while its context's compute state is set and cleared; every view is this
        // device's, and the planes are written (waited for above)
        unsafe {
            let _held = Held::new(&self.d3d).map_err(|e| e.to_string())?;
            let c = &self.context;
            c.CSSetShader(&self.shader, None);
            c.CSSetShaderResources(
                0,
                Some(&[
                    Some(self.slots[i].srv[0].clone()),
                    Some(self.slots[i].srv[1].clone()),
                ]),
            );
            let uavs = [Some(views[0].clone()), Some(views[1].clone())];
            c.CSSetUnorderedAccessViews(0, 2, Some(uavs.as_ptr()), None);
            c.Dispatch(self.size.0.div_ceil(8), self.size.1.div_ceil(8), 1);
            // unbound, so the encoder's own use of the texture sees it free
            c.CSSetShaderResources(0, Some(&[None, None]));
            c.CSSetUnorderedAccessViews(0, 2, Some([None, None].as_ptr()), None);
            c.CSSetShader(None::<&ID3D11ComputeShader>, None);
            self.fenced += 1;
            c.Signal(&self.fence, self.fenced)
                .map_err(failed("the fence"))?;
            c.Flush();
        }
        // the allocator's buffer says it holds nothing until told its length, and the sink writer refuses an empty one
        // SAFETY: the sample's one buffer, a 2D one over the texture
        unsafe {
            let buffer = sample
                .GetBufferByIndex(0)
                .map_err(failed("the encoder's frame"))?;
            let len = buffer
                .cast::<IMF2DBuffer>()
                .map_err(failed("the encoder's frame"))?
                .GetContiguousLength()
                .map_err(failed("the encoder's frame"))?;
            buffer
                .SetCurrentLength(len)
                .map_err(failed("the encoder's frame"))?;
        }
        self.slots[i].read = self.fenced;
        self.free.push(i);
        take(n, sample)?;
        Ok(true)
    }

    /// A free sample of the encoder's, waited for while the encoder holds them all.
    fn sample(&mut self, n: u64) -> Result<IMFSample, String> {
        loop {
            // SAFETY: the allocator is this export's
            match unsafe { self.allocator.AllocateSample() } {
                Ok(s) => return Ok(s),
                Err(e) if e.code() == MF_E_SAMPLEALLOCATOR_EMPTY => self
                    .returned
                    .wait(&format!("frame {n}: the encoder letting a frame go"))?,
                Err(e) => return Err(format!("frame {n}: Media Foundation: a sample: {e}")),
            }
        }
    }

    /// The views that write the planes of `texture`'s array slice `slice`, made once.
    fn views_of(
        &mut self,
        texture: &ID3D11Texture2D,
        slice: u32,
    ) -> Result<[ID3D11UnorderedAccessView; 2], String> {
        if let Some((_, _, v)) = self
            .views
            .iter()
            .find(|(t, s, _)| t == texture && *s == slice)
        {
            return Ok(v.clone());
        }
        let mut desc = D3D11_TEXTURE2D_DESC::default();
        // SAFETY: the texture's own description
        unsafe { texture.GetDesc(&mut desc) };
        let (planes, _) = if desc.Format == DXGI_FORMAT_P010 {
            formats(Layout::P010)
        } else {
            formats(Layout::Nv12)
        }
        .ok_or("no planes")?;
        let d3d3 = self
            .d3d
            .cast::<ID3D11Device3>()
            .map_err(failed("the device"))?;
        let view = |plane: u32| -> Result<ID3D11UnorderedAccessView, String> {
            let d = D3D11_UNORDERED_ACCESS_VIEW_DESC1 {
                Format: planes[plane as usize],
                ViewDimension: D3D11_UAV_DIMENSION_TEXTURE2DARRAY,
                Anonymous: D3D11_UNORDERED_ACCESS_VIEW_DESC1_0 {
                    Texture2DArray: D3D11_TEX2D_ARRAY_UAV1 {
                        MipSlice: 0,
                        FirstArraySlice: slice,
                        ArraySize: 1,
                        PlaneSlice: plane,
                    },
                },
            };
            let mut v = None::<ID3D11UnorderedAccessView1>;
            // SAFETY: a view of one plane of the allocator's texture, which it was bound for
            unsafe { d3d3.CreateUnorderedAccessView1(texture, Some(&d), Some(&mut v)) }
                .map_err(failed("a view of the encoder's frame"))?;
            v.ok_or_else(|| "D3D11: no view of the encoder's frame".to_string())?
                .cast::<ID3D11UnorderedAccessView>()
                .map_err(failed("a view of the encoder's frame"))
        };
        let v = [view(0)?, view(1)?];
        self.views.push((texture.clone(), slice, v.clone()));
        Ok(v)
    }
}

impl Drop for GpuPlanes {
    fn drop(&mut self) {
        // the callback holds the event's handle: cleared before the event is closed
        // SAFETY: the allocator is this export's
        unsafe {
            if let Ok(cb) = self.allocator.cast::<IMFVideoSampleAllocatorCallback>() {
                let _ = cb.SetCallback(None::<&IMFVideoSampleAllocatorNotify>);
            }
            let _ = self.allocator.UninitializeSampleAllocator();
        }
    }
}

/// The D3D11 texture behind a sample from the allocator, and its array slice.
fn texture_of(sample: &IMFSample) -> Result<(ID3D11Texture2D, u32), String> {
    // SAFETY: the sample's one buffer, a DXGI one from the allocator
    unsafe {
        let buffer = sample
            .GetBufferByIndex(0)
            .map_err(failed("the encoder's frame"))?
            .cast::<IMFDXGIBuffer>()
            .map_err(failed("the encoder's frame"))?;
        let mut raw = std::ptr::null_mut();
        buffer
            .GetResource(&ID3D11Texture2D::IID, &mut raw)
            .map_err(failed("the encoder's frame"))?;
        let texture = ID3D11Texture2D::from_raw(raw);
        let slice = buffer
            .GetSubresourceIndex()
            .map_err(failed("the encoder's frame"))?;
        Ok((texture, slice))
    }
}
