//! Shader modules made from WGSL, whatever backend compiles them.
//!
//! On D3D12 wgpu hands naga's HLSL to FXC, which proves a function returns only by its last statement being
//! a `return`, or an `if` whose two branches each end that way. A WGSL function that ends in a `switch` whose
//! cases all return is valid WGSL and compiles everywhere else, but FXC rejects it with "X3507: Not all control paths return a value", and the pipeline that uses it is never made.
//! So on D3D12 every WGSL source goes through naga here first: a function whose end FXC cannot see as a return
//! gets a `return` of its result type's zero value after it, which no path reaches.

use std::borrow::Cow;

/// A shader module from WGSL, made so that this device's backend compiles it.
pub fn module(device: &wgpu::Device, label: &str, wgsl: &str) -> wgpu::ShaderModule {
    #[cfg(windows)]
    let source = if device.adapter_info().backend == wgpu::Backend::Dx12 {
        fxc_source(wgsl)
    } else {
        wgpu::ShaderSource::Wgsl(Cow::Borrowed(wgsl))
    };
    #[cfg(not(windows))]
    let source = wgpu::ShaderSource::Wgsl(Cow::Borrowed(wgsl));
    device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some(label),
        source,
    })
}

#[cfg(windows)]
/// The module FXC accepts: `wgsl` parsed, its functions ending in a return FXC sees. WGSL naga cannot parse is
/// handed on unchanged, so wgpu reports its error as it does on every other backend.
fn fxc_source(wgsl: &str) -> wgpu::ShaderSource<'_> {
    match naga::front::wgsl::parse_str(wgsl) {
        Ok(mut module) => {
            end_with_returns(&mut module);
            wgpu::ShaderSource::Naga(Cow::Owned(module))
        }
        Err(_) => wgpu::ShaderSource::Wgsl(Cow::Borrowed(wgsl)),
    }
}

#[cfg(any(windows, all(test, not(target_arch = "wasm32"))))]
/// Every function and entry point with a result ends in a statement FXC sees returning.
pub(crate) fn end_with_returns(module: &mut naga::Module) {
    for (_, function) in module.functions.iter_mut() {
        end_with_return(function);
    }
    for entry in module.entry_points.iter_mut() {
        end_with_return(&mut entry.function);
    }
}

#[cfg(any(windows, all(test, not(target_arch = "wasm32"))))]
fn end_with_return(function: &mut naga::Function) {
    let Some(result) = &function.result else {
        return;
    };
    if returns(&function.body) {
        return;
    }
    let zero = function.expressions.append(
        naga::Expression::ZeroValue(result.ty),
        naga::Span::UNDEFINED,
    );
    function.body.push(
        naga::Statement::Return { value: Some(zero) },
        naga::Span::UNDEFINED,
    );
}

#[cfg(any(windows, all(test, not(target_arch = "wasm32"))))]
/// Whether FXC sees every path through `block` return: its last statement is a `return`, or a block or an `if`
/// whose every branch does. A `switch` or a loop never counts, whatever its bodies do, and nor does `discard`.
fn returns(block: &naga::Block) -> bool {
    match block.last() {
        Some(naga::Statement::Return { .. }) => true,
        Some(naga::Statement::Block(inner)) => returns(inner),
        Some(naga::Statement::If { accept, reject, .. }) => returns(accept) && returns(reject),
        _ => false,
    }
}

#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests {
    use super::*;

    fn checked(module: &naga::Module) {
        naga::valid::Validator::new(
            naga::valid::ValidationFlags::all(),
            naga::valid::Capabilities::all(),
        )
        .validate(module)
        .expect("valid after the returns are added");
    }

    fn function<'a>(module: &'a naga::Module, name: &str) -> &'a naga::Function {
        module
            .functions
            .iter()
            .map(|(_, f)| f)
            .chain(module.entry_points.iter().map(|e| &e.function))
            .find(|f| f.name.as_deref() == Some(name))
            .unwrap()
    }

    fn ends_in_zero(function: &naga::Function) -> bool {
        match function.body.last() {
            Some(naga::Statement::Return { value: Some(v) }) => {
                matches!(function.expressions[*v], naga::Expression::ZeroValue(_))
            }
            _ => false,
        }
    }

    #[test]
    fn a_switch_at_the_end_gets_a_return_after_it() {
        let mut module = naga::front::wgsl::parse_str(
            "fn by_switch(i: u32) -> f32 {
               switch i { case 0u: { return 1.0; } default: { return 2.0; } }
             }
             fn nested(i: u32) -> vec2<f32> {
               if i == 0u { return vec2(0.0); }
               switch i { case 1u: { return vec2(1.0); } default: { return vec2(2.0); } }
             }
             fn by_if(i: u32) -> f32 {
               if i == 0u { return 1.0; } else { return 2.0; }
             }
             fn by_return(i: u32) -> f32 { return f32(i); }
             fn nothing(i: u32) { _ = i; }
             @fragment fn fs(@builtin(position) p: vec4<f32>) -> @location(0) vec4<f32> {
               switch u32(p.x) { default: { return p; } }
             }",
        )
        .unwrap();
        end_with_returns(&mut module);
        checked(&module);
        assert!(ends_in_zero(function(&module, "by_switch")));
        assert!(ends_in_zero(function(&module, "nested")));
        assert!(ends_in_zero(function(&module, "fs")));
        assert!(!ends_in_zero(function(&module, "by_if")));
        assert!(!ends_in_zero(function(&module, "by_return")));
        assert!(
            function(&module, "nothing")
                .body
                .last()
                .is_none_or(|s| !matches!(s, naga::Statement::Return { value: Some(_) }))
        );
    }

    /// The engine's own shaders, as the renderer puts them together, stay valid with their returns added.
    #[test]
    fn the_engines_shaders_take_the_returns() {
        let sources = [
            [
                crate::colour::wgsl().as_str(),
                include_str!("shaders.wgsl"),
                include_str!("ocio.wgsl"),
                include_str!("pictures.wgsl"),
            ]
            .concat(),
            include_str!("mips.wgsl").to_owned(),
            include_str!("yuv.wgsl").to_owned(),
        ];
        for source in &sources {
            let mut module = naga::front::wgsl::parse_str(source).unwrap();
            end_with_returns(&mut module);
            checked(&module);
        }
        let mut module = naga::front::wgsl::parse_str(&sources[0]).unwrap();
        end_with_returns(&mut module);
        assert!(ends_in_zero(function(&module, "curve_formula")));
    }
    /// Random bodies of nested `if`s, `switch`es and `return`s, every path returning as WGSL requires: each
    /// stays valid with its returns added, ends in a return FXC sees, and is left alone when it already did.
    #[test]
    fn random_bodies_all_end_in_a_return_fxc_sees() {
        let mut seed = 0x2262_u64;
        let mut next = move |n: u64| {
            seed = seed
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            (seed >> 33) % n
        };
        // a block whose every path returns
        fn body(depth: u32, next: &mut dyn FnMut(u64) -> u64, out: &mut String) {
            let pick = if depth == 0 { 0 } else { next(4) };
            match pick {
                0 => out.push_str(&format!("return {}.0;", next(9))),
                1 => {
                    out.push_str("if i > 1u { ");
                    body(depth - 1, next, out);
                    out.push_str(" } else { ");
                    body(depth - 1, next, out);
                    out.push_str(" }");
                }
                2 => {
                    out.push_str("switch i { case 0u: { ");
                    body(depth - 1, next, out);
                    out.push_str(" } default: { ");
                    body(depth - 1, next, out);
                    out.push_str(" } }");
                }
                _ => {
                    out.push_str("if i == 2u { return 2.0; } { ");
                    body(depth - 1, next, out);
                    out.push_str(" }");
                }
            }
        }
        for case in 0..500 {
            let mut text = String::from("fn f(i: u32) -> f32 { ");
            body(1 + (case % 4), &mut next, &mut text);
            text.push_str(" }");
            let mut module = naga::front::wgsl::parse_str(&text).unwrap();
            let before = function(&module, "f").body.len();
            let already = returns(&function(&module, "f").body);
            end_with_returns(&mut module);
            checked(&module);
            let f = function(&module, "f");
            assert!(returns(&f.body), "{text}");
            assert_eq!(f.body.len(), before + usize::from(!already), "{text}");
        }
    }
}
