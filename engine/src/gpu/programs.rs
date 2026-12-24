//! OpenColorIO conversions the renderer's shaders run (docs/decisions/colour.md#ocio-gpu): each processor's program
//! (moga-format `ocio::Program`) kept once in one RGBA f32 texture, `colour_programs` (frame group, binding 5), and
//! found by its start texel. `ocio.wgsl` `ocio_run` reads a program with the CPU's arithmetic.
//!
//! One texture for every program, rather than a shader per conversion: no pipeline is made when a project's media,
//! layers or view ask for a new conversion, and a frame binds the same group whatever it converts. A program is added
//! once, keyed by its texels (the same conversion asked for by two media is stored once); the texture grows by whole
//! rows and is made again only when it runs out, so the frame's group is made again then too.

use std::collections::HashMap;

/// Texels a row (`ocio.wgsl` PROGRAM_WIDTH).
pub(crate) const WIDTH: u32 = 2048;

pub(crate) struct Programs {
    texture: wgpu::Texture,
    pub(crate) view: wgpu::TextureView,
    /// every program's texels, in the texture's order
    texels: Vec<[f32; 4]>,
    /// where each program starts, by its texels' hash
    starts: HashMap<u64, u32>,
    /// rows of the texture; none while it has to be made again
    pub(crate) rows: u32,
    /// the texture was made again: the frame's group binds the old view
    pub(crate) rebind: bool,
}

fn texture(device: &wgpu::Device, rows: u32) -> (wgpu::Texture, wgpu::TextureView) {
    let texture = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("moga-gpu colour programs"),
        size: wgpu::Extent3d {
            width: WIDTH,
            height: rows,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba32Float,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
        texture_binding_view_dimension: None,
    });
    let view = texture.create_view(&Default::default());
    (texture, view)
}

impl Programs {
    pub(crate) fn new(device: &wgpu::Device) -> Self {
        let (texture, view) = texture(device, 1);
        Programs {
            texture,
            view,
            texels: vec![],
            starts: HashMap::new(),
            rows: 1,
            rebind: false,
        }
    }

    /// Where `program` starts in `colour_programs`, added (and uploaded) the first time it is asked for.
    pub(crate) fn start(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        program: &crate::ocio::Program,
    ) -> u32 {
        let texels = program.texels();
        let k = program.key();
        if let Some(&s) = self.starts.get(&k) {
            return s;
        }
        let start = self.texels.len() as u32;
        self.texels.extend_from_slice(texels);
        self.starts.insert(k, start);
        if !self.fit(device, queue) {
            self.upload(queue, start / WIDTH, self.used());
        }
        start
    }

    /// Makes the texture again, with every program, when it does not hold them; whether it did.
    pub(crate) fn fit(&mut self, device: &wgpu::Device, queue: &wgpu::Queue) -> bool {
        let need = self.used().max(1);
        if need <= self.rows {
            return false;
        }
        // grown by doubling, so a project adding programs one by one makes the texture again a few times only
        self.rows = need.next_power_of_two();
        (self.texture, self.view) = texture(device, self.rows);
        self.rebind = true;
        self.upload(queue, 0, need);
        true
    }

    /// Has the texture made again before the next frame, each program where it was: starts are kept by who asked.
    #[cfg(not(target_arch = "wasm32"))]
    pub(crate) fn forget(&mut self) {
        self.rows = 0;
    }

    /// Rows the programs take.
    fn used(&self) -> u32 {
        (self.texels.len() as u32).div_ceil(WIDTH)
    }

    /// Rows `first..last` written from `texels`.
    fn upload(&self, queue: &wgpu::Queue, first: u32, last: u32) {
        let mut bytes = Vec::with_capacity(((last - first) * WIDTH * 16) as usize);
        for i in first * WIDTH..last * WIDTH {
            let t = self.texels.get(i as usize).copied().unwrap_or([0.0; 4]);
            for v in t {
                bytes.extend_from_slice(&v.to_le_bytes());
            }
        }
        queue.write_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &self.texture,
                mip_level: 0,
                origin: wgpu::Origin3d {
                    x: 0,
                    y: first,
                    z: 0,
                },
                aspect: wgpu::TextureAspect::All,
            },
            &bytes,
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(WIDTH * 16),
                rows_per_image: Some(last - first),
            },
            wgpu::Extent3d {
                width: WIDTH,
                height: last - first,
                depth_or_array_layers: 1,
            },
        );
    }
}
