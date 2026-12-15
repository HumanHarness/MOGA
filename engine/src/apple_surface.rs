//! IOSurface-backed `CVPixelBuffer`s as wgpu textures on the engine's Metal device, so frames pass between the engine
//! and Apple's media frameworks (VideoToolbox, AVFoundation) with nothing copied: the encoder reads what the engine
//! drew, the engine samples what the decoder wrote. Shared by `encode::apple` and the decode seam (`media::apple`).
//!
//! A texture made here aliases the pixel buffer's memory: keep the pixel buffer alive as long as the texture, and do
//! not hand the buffer to a framework while the GPU may still be writing to it (wait for the submission first).

use std::ptr::NonNull;

use objc2_core_foundation::{CFBoolean, CFDictionary, CFNumber, CFRetained, CFString, CFType};
use objc2_core_video::{
    CVPixelBuffer, CVPixelBufferCreate, CVPixelBufferGetHeight, CVPixelBufferGetHeightOfPlane,
    CVPixelBufferGetIOSurface, CVPixelBufferGetPixelFormatType, CVPixelBufferGetWidth,
    CVPixelBufferGetWidthOfPlane, CVPixelBufferIsPlanar, kCVPixelBufferIOSurfacePropertiesKey,
    kCVPixelBufferMetalCompatibilityKey, kCVPixelFormatType_32BGRA, kCVReturnSuccess,
};
use objc2_metal::{
    MTLDevice, MTLPixelFormat, MTLStorageMode, MTLTextureDescriptor, MTLTextureType,
    MTLTextureUsage,
};
use wgpu::hal::api::Metal;

/// How a bi-planar Y′CbCr pixel format stores its values: (16 bits a value rather than 8, full range rather than
/// limited). 8-bit NV12 and its 4:2:2 and 4:4:4 kin, 10-bit (in the top bits of 16: P010, P210 and theirs) and 16-bit
/// ones; None for any other format.
pub fn yuv_format(format: u32) -> Option<(bool, bool)> {
    use objc2_core_video::*;
    let kinds = [
        (
            kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange,
            false,
            false,
        ),
        (
            kCVPixelFormatType_422YpCbCr8BiPlanarVideoRange,
            false,
            false,
        ),
        (
            kCVPixelFormatType_444YpCbCr8BiPlanarVideoRange,
            false,
            false,
        ),
        (kCVPixelFormatType_420YpCbCr8BiPlanarFullRange, false, true),
        (kCVPixelFormatType_422YpCbCr8BiPlanarFullRange, false, true),
        (kCVPixelFormatType_444YpCbCr8BiPlanarFullRange, false, true),
        (
            kCVPixelFormatType_420YpCbCr10BiPlanarVideoRange,
            true,
            false,
        ),
        (
            kCVPixelFormatType_422YpCbCr10BiPlanarVideoRange,
            true,
            false,
        ),
        (
            kCVPixelFormatType_444YpCbCr10BiPlanarVideoRange,
            true,
            false,
        ),
        (
            kCVPixelFormatType_422YpCbCr16BiPlanarVideoRange,
            true,
            false,
        ),
        (
            kCVPixelFormatType_444YpCbCr16BiPlanarVideoRange,
            true,
            false,
        ),
        (kCVPixelFormatType_420YpCbCr10BiPlanarFullRange, true, true),
        (kCVPixelFormatType_422YpCbCr10BiPlanarFullRange, true, true),
        (kCVPixelFormatType_444YpCbCr10BiPlanarFullRange, true, true),
    ];
    kinds
        .iter()
        .find(|k| k.0 == format)
        .map(|&(_, sixteen, full)| (sixteen, full))
}

/// The wgpu format of a plane of a pixel buffer this module can share: a bi-planar Y′CbCr one's Y′ (R8 or R16) and
/// CbCr (RG8 or RG16; [`yuv_format`]), or BGRA.
pub fn plane_format(pb: &CVPixelBuffer, plane: usize) -> Option<wgpu::TextureFormat> {
    let f = CVPixelBufferGetPixelFormatType(pb);
    if let Some((sixteen, _)) = yuv_format(f) {
        match (plane, sixteen) {
            (0, false) => Some(wgpu::TextureFormat::R8Unorm),
            (1, false) => Some(wgpu::TextureFormat::Rg8Unorm),
            (0, true) => Some(wgpu::TextureFormat::R16Unorm),
            (1, true) => Some(wgpu::TextureFormat::Rg16Unorm),
            _ => None,
        }
    } else if f == kCVPixelFormatType_32BGRA && plane == 0 {
        Some(wgpu::TextureFormat::Bgra8Unorm)
    } else {
        None
    }
}

/// A plane of an IOSurface-backed pixel buffer as a wgpu texture on `device` (which must be wgpu's Metal backend), usable
/// as a render attachment and for sampling. `None` when the buffer has no IOSurface, its format is not one
/// [`plane_format`] knows, or the device is not Metal.
pub fn texture_from_pixel_buffer(
    device: &wgpu::Device,
    pb: &CVPixelBuffer,
    plane: usize,
) -> Option<wgpu::Texture> {
    plane_texture(
        device,
        pb,
        plane,
        wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
    )
}

fn plane_texture(
    device: &wgpu::Device,
    pb: &CVPixelBuffer,
    plane: usize,
    usage: wgpu::TextureUsages,
) -> Option<wgpu::Texture> {
    let format = plane_format(pb, plane)?;
    let (w, h) = if CVPixelBufferIsPlanar(pb) {
        (
            CVPixelBufferGetWidthOfPlane(pb, plane),
            CVPixelBufferGetHeightOfPlane(pb, plane),
        )
    } else {
        (CVPixelBufferGetWidth(pb), CVPixelBufferGetHeight(pb))
    };
    let surface = CVPixelBufferGetIOSurface(Some(pb))?;
    let mtl_format = match format {
        wgpu::TextureFormat::R8Unorm => MTLPixelFormat::R8Unorm,
        wgpu::TextureFormat::Rg8Unorm => MTLPixelFormat::RG8Unorm,
        wgpu::TextureFormat::R16Unorm => MTLPixelFormat::R16Unorm,
        wgpu::TextureFormat::Rg16Unorm => MTLPixelFormat::RG16Unorm,
        _ => MTLPixelFormat::BGRA8Unorm,
    };
    // SAFETY: the hal device is only read for its MTLDevice; the texture made from the IOSurface is described exactly as
    // the wgpu texture below, and is initialised (the surface's memory is whatever the buffer holds)
    unsafe {
        let hal = device.as_hal::<Metal>()?;
        let raw = hal.raw_device();
        let desc = MTLTextureDescriptor::texture2DDescriptorWithPixelFormat_width_height_mipmapped(
            mtl_format, w, h, false,
        );
        let mut metal = MTLTextureUsage::empty();
        if usage.contains(wgpu::TextureUsages::STORAGE_BINDING) {
            metal |= MTLTextureUsage::ShaderWrite;
        }
        if usage.contains(wgpu::TextureUsages::TEXTURE_BINDING) {
            metal |= MTLTextureUsage::ShaderRead;
        }
        if usage.contains(wgpu::TextureUsages::RENDER_ATTACHMENT) {
            metal |= MTLTextureUsage::RenderTarget;
        }
        desc.setUsage(metal);
        desc.setStorageMode(MTLStorageMode::Shared);
        let mtl = raw.newTextureWithDescriptor_iosurface_plane(&desc, &surface, plane)?;
        let hal_texture = wgpu::hal::metal::Device::texture_from_raw(
            mtl,
            format,
            MTLTextureType::Type2D,
            1,
            1,
            wgpu::hal::CopyExtent {
                width: w as u32,
                height: h as u32,
                depth: 1,
            },
            // the texture is ours (an IOSurface's): nothing else to release with it
            None,
        );
        drop(hal);
        Some(device.create_texture_from_hal::<Metal>(
            hal_texture,
            &wgpu::TextureDescriptor {
                label: Some("moga-gpu iosurface"),
                size: wgpu::Extent3d {
                    width: w as u32,
                    height: h as u32,
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format,
                usage,
                view_formats: &[],
                texture_binding_view_dimension: None,
            },
            // the frame decoded (or the page drawn) is its contents: wgpu never clears it; its state unknown to wgpu
            wgpu::TextureUses::UNINITIALIZED,
            true,
        ))
    }
}

/// The attributes of a pixel buffer this module can share: IOSurface-backed and Metal-compatible, of `format`
/// (a `kCVPixelFormatType_*`), sized `width`×`height`. Also what an encoder session or pixel buffer pool is asked for.
pub fn shareable_attributes(
    format: u32,
    width: usize,
    height: usize,
) -> CFRetained<CFDictionary<CFString, CFType>> {
    use objc2_core_video::{
        kCVPixelBufferHeightKey, kCVPixelBufferPixelFormatTypeKey, kCVPixelBufferWidthKey,
    };
    let none = CFDictionary::<CFString, CFType>::empty();
    // SAFETY: Core Video's keys are immutable statics
    let keys: [&CFString; 5] = unsafe {
        [
            kCVPixelBufferPixelFormatTypeKey,
            kCVPixelBufferWidthKey,
            kCVPixelBufferHeightKey,
            kCVPixelBufferIOSurfacePropertiesKey,
            kCVPixelBufferMetalCompatibilityKey,
        ]
    };
    let (f, w, h) = (
        CFNumber::new_i64(format as i64),
        CFNumber::new_i64(width as i64),
        CFNumber::new_i64(height as i64),
    );
    CFDictionary::from_slices(
        &keys,
        &[
            f.as_ref(),
            w.as_ref(),
            h.as_ref(),
            none.as_ref(),
            CFBoolean::new(true).as_ref(),
        ],
    )
}

/// A new IOSurface-backed pixel buffer of `format` with a texture for each of its planes.
pub fn pixel_buffer_for(
    device: &wgpu::Device,
    width: usize,
    height: usize,
    format: u32,
    usage: wgpu::TextureUsages,
) -> Option<(CFRetained<CVPixelBuffer>, Vec<wgpu::Texture>)> {
    let attrs = shareable_attributes(format, width, height);
    let mut out: *mut CVPixelBuffer = std::ptr::null_mut();
    // SAFETY: a valid attributes dictionary and out pointer; the buffer comes back +1 and is owned below
    let pb = unsafe {
        let r = CVPixelBufferCreate(
            None,
            width,
            height,
            format,
            Some(attrs.as_opaque()),
            NonNull::from(&mut out),
        );
        if r != kCVReturnSuccess {
            return None;
        }
        CFRetained::from_raw(NonNull::new(out)?)
    };
    let planes = if CVPixelBufferIsPlanar(&pb) { 2 } else { 1 };
    // An IOSurface may reject shader writes even when Metal supports them for ordinary textures.
    // Retry the pair together so both planes always use the same conversion.
    let make = |usage| {
        (0..planes)
            .map(|p| plane_texture(device, &pb, p, usage))
            .collect::<Option<Vec<_>>>()
    };
    let textures = make(usage).or_else(|| {
        if usage.contains(wgpu::TextureUsages::STORAGE_BINDING) {
            make(wgpu::TextureUsages::RENDER_ATTACHMENT)
        } else {
            None
        }
    })?;
    Some((pb, textures))
}
