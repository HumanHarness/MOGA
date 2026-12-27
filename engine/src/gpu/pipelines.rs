//! How the renderer's pipelines are made. Compiling their shaders is most of what a renderer costs to start (on D3D12
//! nothing is kept from one start to the next: #2401), so those every film may need are made at once there, on a
//! thread each, and the slowest, which few films draw with, are made apart ([`Apart`]) and only for a film that needs
//! them: the blend modes that read their backdrop, and the colour configuration's.

use std::sync::{Arc, OnceLock};

use super::kept::Kept;
use super::{Refused, WORK, render_pipeline};

/// Which of pictures.wgsl's shaders draws a picture.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(super) enum PictureShader {
    /// sRGB samples as they are (on the web, where a pipeline is made only when drawn)
    Srgb,
    /// by its tags, or as a camera records it
    Tagged,
    /// read or converted through the project's colour configuration (`ocio.wgsl`)
    Config,
}

/// Makes some of the pipelines.
#[cfg(not(target_arch = "wasm32"))]
pub(super) type Job<'a> = Box<dyn Fn() -> Vec<wgpu::RenderPipeline> + Send + Sync + 'a>;
/// Makes some of the pipelines (the web's device stays on its thread).
#[cfg(target_arch = "wasm32")]
pub(super) type Job<'a> = Box<dyn Fn() -> Vec<wgpu::RenderPipeline> + 'a>;

/// Whether this device's shaders are compiled on threads of their own: D3D12's are, by the compiler linked into this
/// program (DXC). Vulkan's drivers keep what they compiled and gained next to nothing from it (NVIDIA's: 0.20 s against
/// 0.23 s). A thread that has called such a driver takes its locks as it ends, and NVIDIA's can hang there while
/// another thread makes a device, so none are started for no gain.
#[cfg(not(target_arch = "wasm32"))]
pub(super) fn on_threads(device: &wgpu::Device) -> bool {
    device.adapter_info().backend == wgpu::Backend::Dx12
}

/// Makes each job's pipelines in the jobs' order, at once where [`on_threads`].
///
/// wgpu tells an error to the scopes of the thread it happens on. So a job refused on its thread is made again on this
/// one, where the caller's scopes ([`super::Making`]) or the device's handler hear of it as of any other.
#[cfg(not(target_arch = "wasm32"))]
pub(super) fn made(device: &wgpu::Device, jobs: Vec<Job>) -> Vec<Vec<wgpu::RenderPipeline>> {
    if !on_threads(device) {
        return jobs.iter().map(|job| job()).collect();
    }
    // native wgpu answers its error scopes as they pop, so nothing waits here
    let tried = crate::parallel::each(jobs.iter().collect(), |job| {
        pollster::block_on(super::refused_while(device, job))
    });
    tried
        .into_iter()
        .zip(&jobs)
        .map(|(made, job)| made.unwrap_or_else(|_| job()))
        .collect()
}
/// Makes each job's pipelines: the web has no threads for them.
#[cfg(target_arch = "wasm32")]
pub(super) fn made(_: &wgpu::Device, jobs: Vec<Job>) -> Vec<Vec<wgpu::RenderPipeline>> {
    jobs.iter().map(|job| job()).collect()
}

/// Makes one pipeline, on whichever thread.
#[cfg(not(target_arch = "wasm32"))]
type Make = dyn Fn() -> wgpu::RenderPipeline + Send + Sync;
/// Makes one pipeline (the web's device stays on its thread).
#[cfg(target_arch = "wasm32")]
type Make = dyn Fn() -> wgpu::RenderPipeline;

/// A pipeline the renderer is not kept waiting for, as its shader takes D3D12's compiler far longer than the others and
/// most films never draw with it: the blend modes that read their backdrop, and pictures read through the project's
/// colour configuration, whose shader holds the whole of `ocio_run`. A frame that needs it before it is there waits.
#[derive(Clone)]
pub(super) struct Apart {
    device: wgpu::Device,
    /// what its thread is called
    #[cfg(not(target_arch = "wasm32"))]
    name: &'static str,
    make: Arc<Make>,
    made: Arc<OnceLock<Result<wgpu::RenderPipeline, Refused>>>,
    #[cfg(not(target_arch = "wasm32"))]
    making: Arc<std::sync::Once>,
}

impl Apart {
    /// The blend modes that read their backdrop.
    pub(super) fn blend(
        device: &wgpu::Device,
        shader: &wgpu::ShaderModule,
        layout: &wgpu::PipelineLayout,
        kept: &Kept,
    ) -> Self {
        let (on, shader, layout) = (device.clone(), shader.clone(), layout.clone());
        let kept = kept.clone();
        let make = move || {
            let (vs, fs) = ("layer_vs", "blend_fs");
            let made = render_pipeline(&on, &shader, &layout, vs, fs, WORK, None, &kept);
            kept.save_soon();
            made
        };
        Self::new(device, "moga-gpu-blend", Arc::new(make))
    }

    /// Pictures read through the project's colour configuration.
    pub(super) fn config(
        device: &wgpu::Device,
        shader: &wgpu::ShaderModule,
        layout: &wgpu::PipelineLayout,
        kept: &Kept,
    ) -> Self {
        let (on, shader, layout) = (device.clone(), shader.clone(), layout.clone());
        let kept = kept.clone();
        let make = move || {
            let made = picture(&on, &shader, &layout, PictureShader::Config, &kept);
            kept.save_soon();
            made
        };
        Self::new(device, "moga-gpu-config", Arc::new(make))
    }

    fn new(
        device: &wgpu::Device,
        #[cfg_attr(target_arch = "wasm32", allow(unused_variables))] name: &'static str,
        make: Arc<Make>,
    ) -> Self {
        Self {
            device: device.clone(),
            #[cfg(not(target_arch = "wasm32"))]
            name,
            make,
            made: Default::default(),
            #[cfg(not(target_arch = "wasm32"))]
            making: Arc::new(std::sync::Once::new()),
        }
    }

    /// Starts making it on a thread of its own, once, except on Vulkan (and in a browser), where no thread may call the
    /// driver ([`on_threads`]). Answers whether it did: there the frame that needs it makes it, unless [`Self::get`] is
    /// asked before.
    pub(super) fn make(&self) -> bool {
        #[cfg(not(target_arch = "wasm32"))]
        if matches!(
            self.device.adapter_info().backend,
            wgpu::Backend::Dx12 | wgpu::Backend::Metal
        ) {
            self.make_on_a_thread();
            return true;
        }
        false
    }

    /// Has it made ahead of a frame known to need it: on a thread of its own where it can be ([`Self::make`]), else now,
    /// so the wait is where a film opens and not where it plays.
    pub(super) fn expect(&self) {
        if !self.make() {
            // why it is refused is told by the frame that needs it
            let _ = self.get();
        }
    }

    #[cfg(not(target_arch = "wasm32"))]
    fn make_on_a_thread(&self) {
        self.making.call_once(|| {
            let (device, make, made) = (self.device.clone(), self.make.clone(), self.made.clone());
            // no thread to be had: as elsewhere
            let _ = crate::parallel::spawn(self.name.into(), move || {
                made.get_or_init(|| tried(&device, &make));
            });
        });
    }

    #[cfg(test)]
    pub(super) fn is_made(&self) -> bool {
        self.made.get().is_some()
    }

    /// The pipeline, or why the device refused it: no frame that needs it can be drawn then.
    pub(super) fn get(&self) -> Result<&wgpu::RenderPipeline, &Refused> {
        self.made
            .get_or_init(|| tried(&self.device, &self.make))
            .as_ref()
    }
}

/// A pipeline made apart that a renderer still being made will have. A film may be read before then, and what it needs
/// begins as soon as the renderer has the shaders to make it of.
#[cfg(not(target_arch = "wasm32"))]
#[derive(Clone, Default)]
pub(super) struct Awaited(Arc<std::sync::Mutex<(bool, Option<Apart>)>>);

#[cfg(not(target_arch = "wasm32"))]
impl Awaited {
    /// The film needs it.
    pub(super) fn expect(&self) {
        let mut state = self.0.lock().unwrap_or_else(|e| e.into_inner());
        state.0 = true;
        if let Some(apart) = &state.1 {
            apart.expect();
        }
    }

    /// The renderer has it from here on.
    pub(super) fn ready(&self, apart: &Apart) {
        let mut state = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if state.0 {
            apart.expect();
        }
        state.1 = Some(apart.clone());
    }
}

/// Whichever thread makes it, what the device refuses is kept with it: the device's own handler only logs it.
#[cfg(not(target_arch = "wasm32"))]
fn tried(device: &wgpu::Device, make: &Arc<Make>) -> Result<wgpu::RenderPipeline, Refused> {
    pollster::block_on(super::refused_while(device, || make()))
}
/// The web cannot wait for its error scopes in the middle of a frame: the device's handler hears of a refusal.
#[cfg(target_arch = "wasm32")]
fn tried(_: &wgpu::Device, make: &Arc<Make>) -> Result<wgpu::RenderPipeline, Refused> {
    Ok(make())
}

/// The pipeline that draws pictures with `with`.
pub(super) fn picture(
    device: &wgpu::Device,
    shader: &wgpu::ShaderModule,
    layout: &wgpu::PipelineLayout,
    with: PictureShader,
    kept: &Kept,
) -> wgpu::RenderPipeline {
    let fs = match with {
        PictureShader::Srgb => "srgb_picture_fs",
        PictureShader::Tagged => "picture_fs",
        PictureShader::Config => "config_picture_fs",
    };
    let over = Some(wgpu::BlendState::PREMULTIPLIED_ALPHA_BLENDING);
    render_pipeline(device, shader, layout, "picture_vs", fs, WORK, over, kept)
}

#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests {
    use std::collections::HashSet;

    use super::*;

    /// The functions `entry` may call, those they call included.
    fn reached(module: &naga::Module, entry: &str) -> HashSet<String> {
        fn calls(block: &naga::Block, found: &mut Vec<naga::Handle<naga::Function>>) {
            use naga::Statement as S;
            for s in block.iter() {
                match s {
                    S::Call { function, .. } => found.push(*function),
                    S::Block(b) => calls(b, found),
                    S::If { accept, reject, .. } => {
                        calls(accept, found);
                        calls(reject, found);
                    }
                    S::Switch { cases, .. } => cases.iter().for_each(|c| calls(&c.body, found)),
                    S::Loop {
                        body, continuing, ..
                    } => {
                        calls(body, found);
                        calls(continuing, found);
                    }
                    _ => {}
                }
            }
        }
        let at = module.entry_points.iter().find(|e| e.name == entry);
        let mut found = vec![];
        calls(&at.expect(entry).function.body, &mut found);
        let mut names = HashSet::new();
        while let Some(f) = found.pop() {
            let f = &module.functions[f];
            if names.insert(f.name.clone().unwrap_or_default()) {
                calls(&f.body, &mut found);
            }
        }
        names
    }

    /// What a renderer makes before its first frame leaves the colour configuration's interpreter out: it was most of
    /// what D3D12 compiled, and kept the preview empty for seconds (#2401).
    #[test]
    fn only_what_a_colour_configuration_needs_holds_its_interpreter() {
        let module = naga::front::wgsl::parse_str(&crate::gpu::shaders()).unwrap();
        let holding: HashSet<&str> = module
            .entry_points
            .iter()
            .map(|e| e.name.as_str())
            .filter(|e| reached(&module, e).contains("ocio_run"))
            .collect();
        assert_eq!(holding, HashSet::from(["config_picture_fs", "present_fs"]));
    }

    /// What a film needs is made ahead whether the film is read before the renderer has its shaders or after, and not
    /// at all for a film that does not need it (#2712).
    #[test]
    fn a_pipeline_is_made_ahead_once_a_film_needs_it() {
        for backends in [
            wgpu::Backends::DX12,
            wgpu::Backends::VULKAN,
            wgpu::Backends::METAL,
        ] {
            let Some((_, device, _)) = crate::gpu::device_on(backends) else {
                eprintln!("skipped {backends:?}: not here");
                continue;
            };
            // no shader to make it of: refused at once, which is an answer too
            let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
                label: None,
                source: wgpu::ShaderSource::Wgsl("".into()),
            });
            let layout = device.create_pipeline_layout(&Default::default());
            let made = |apart: &Apart| {
                let until = std::time::Instant::now() + std::time::Duration::from_secs(20);
                while !apart.is_made() && std::time::Instant::now() < until {
                    std::thread::sleep(std::time::Duration::from_millis(5));
                }
                apart.is_made()
            };
            for film_first in [true, false] {
                let (awaited, apart) = (
                    Awaited::default(),
                    Apart::blend(&device, &shader, &layout, &Kept::default()),
                );
                if film_first {
                    awaited.expect();
                    awaited.ready(&apart);
                } else {
                    awaited.ready(&apart);
                    assert!(!apart.is_made(), "{backends:?}: nothing needs it yet");
                    awaited.expect();
                }
                assert!(made(&apart), "{backends:?}: film first {film_first}");
            }
            // one a film only may need: made on another thread, or left to the frame that needs it, never made here
            let offered = Apart::blend(&device, &shader, &layout, &Kept::default());
            if offered.make() {
                assert!(made(&offered), "{backends:?}");
            } else {
                assert!(!offered.is_made(), "{backends:?}");
            }
        }
    }

    /// A pipeline refused on a thread of its own is told to the scopes of whoever asked for it, as #2262's was.
    #[test]
    fn a_refused_pipeline_is_told_to_the_caller_on_every_backend() {
        for backends in [
            wgpu::Backends::DX12,
            wgpu::Backends::VULKAN,
            wgpu::Backends::METAL,
        ] {
            let Some((_, device, _)) = crate::gpu::device_on(backends) else {
                eprintln!("skipped {backends:?}: not here");
                continue;
            };
            // the vertex entry a picture's pipeline names, and no fragment one
            let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
                label: None,
                source: wgpu::ShaderSource::Wgsl(
                    "@vertex fn picture_vs() -> @builtin(position) vec4f { return vec4f(); }"
                        .into(),
                ),
            });
            let layout = device.create_pipeline_layout(&Default::default());
            let jobs: Vec<Job> = vec![
                Box::new(Vec::new),
                Box::new(|| {
                    vec![picture(
                        &device,
                        &shader,
                        &layout,
                        PictureShader::Tagged,
                        &Kept::default(),
                    )]
                }),
            ];
            let made =
                pollster::block_on(crate::gpu::refused_while(&device, || made(&device, jobs)));
            let refused = made.expect_err("a shader without the entry is refused");
            assert!(
                refused.message.contains("picture_fs"),
                "{backends:?}: {refused}"
            );
            for ahead in [true, false] {
                for (apart, entry) in [
                    (
                        Apart::config(&device, &shader, &layout, &Kept::default()),
                        "config_picture_fs",
                    ),
                    // no such vertex entry in this shader either
                    (
                        Apart::blend(&device, &shader, &layout, &Kept::default()),
                        "layer_vs",
                    ),
                ] {
                    if ahead {
                        apart.make_on_a_thread();
                    }
                    let refused = apart.get().expect_err("one made apart too");
                    assert!(refused.message.contains(entry), "{backends:?}: {refused}");
                }
            }
        }
    }
}
