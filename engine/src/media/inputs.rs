//! Files' input colour spaces from the project's colour configuration (docs/decisions/colour.md#input-space): the
//! one place the engine turns what a file is said to be recorded in (a colour interpretation's id, or `ocio:` and a
//! space of the config) into the [`Source`] it is drawn from. A native engine reads the config named in the project's
//! moga.json itself; a web engine, which reads no files, is handed it (the protocol's `colour_config`).

use std::collections::HashMap;
use std::sync::Arc;

#[cfg(not(target_arch = "wasm32"))]
use moga_format::ocio::Bundle;
use moga_format::ocio::{Config, Input, Program};

use crate::colour::{CONFIG_SPACE, InputRef, Source};

/// The config the project's files are read through, and what each of its spaces became.
/// moga.json's modification time, and the config path and working space its `colour` named then
#[cfg(not(target_arch = "wasm32"))]
type Seen = (Option<std::time::SystemTime>, Option<(String, String)>);

#[derive(Default)]
pub(crate) struct Inputs {
    /// the config, and the working space its conversions end in
    config: Option<(Arc<Config>, String)>,
    /// moga.json's `colour` as last read (native): read again when the file changes
    #[cfg(not(target_arch = "wasm32"))]
    seen: Option<Seen>,
    /// each space as written after `ocio:`, resolved once per config
    resolved: HashMap<String, Option<Arc<Input>>>,
    /// what a [`InputRef::program`] names, for the renderer
    by_key: HashMap<u64, Arc<Input>>,
    /// each space a layer's colour space transform ends in, as written after `ocio:`: the config's conversion from
    /// the working space to it, resolved once per config
    targets: HashMap<String, Option<Arc<Program>>>,
}

impl Inputs {
    /// The config the project's files are read through from now on (None: MOGA's built-in colour management, where
    /// no `ocio:` space resolves). Everything resolved before is let go.
    pub(crate) fn set(&mut self, config: Option<(Config, String)>) {
        self.config = config.map(|(c, w)| (Arc::new(c), w));
        self.resolved.clear();
        self.by_key.clear();
        self.targets.clear();
    }

    pub(crate) fn has_config(&self) -> bool {
        self.config.is_some()
    }

    /// Reads moga.json's `colour` again when the file changed since, and the config it names: true when what the
    /// engine reads through changed. A config that does not load is said once and read as none: the files that name
    /// its spaces are drawn by their tags, and `project_colour` tells the person why (ops/project-colour.ts). The web
    /// engine reads no files: its host sends the config ([`Inputs::set`], protocol `colourConfig`).
    #[cfg(not(target_arch = "wasm32"))]
    pub(crate) fn read(&mut self, root: &std::path::Path) -> bool {
        let file = root.join("moga.json");
        let modified = std::fs::metadata(&file).and_then(|m| m.modified()).ok();
        if self.seen.as_ref().is_some_and(|(m, _)| *m == modified) {
            return false;
        }
        #[derive(serde::Deserialize)]
        struct Colour {
            config: String,
            working: String,
        }
        #[derive(serde::Deserialize)]
        struct Project {
            colour: Option<Colour>,
        }
        let named = std::fs::read(&file)
            .ok()
            .and_then(|b| serde_json::from_slice::<Project>(&b).ok())
            .and_then(|p| p.colour)
            .map(|c| (c.config, c.working));
        let was = self.seen.replace((modified, named.clone()));
        if was.is_some_and(|(_, w)| w == named) {
            return false;
        }
        let config = named.and_then(|(path, working)| {
            let at = root.join(&path);
            match Bundle::read(&at).and_then(|b| Config::load(&b)) {
                Ok(c) => Some((c, working)),
                Err(e) => {
                    eprintln!("moga-gpu: colour configuration {path}: {}", e.message);
                    None
                }
            }
        });
        self.set(config);
        true
    }

    /// What a file said to be recorded in `id` is drawn from: a colour interpretation's id (`colour::camera`), or
    /// `ocio:` and a space of the config. None when there is no such interpretation, no config, or the config has no
    /// usable space of that name (said once): the file is then drawn by its own tags.
    pub(crate) fn resolve(&mut self, id: &str) -> Option<Source> {
        let Some(space) = id.strip_prefix(CONFIG_SPACE) else {
            return Source::interpret(id);
        };
        let input = match self.resolved.get(space) {
            Some(i) => i.clone(),
            None => {
                let got = match &self.config {
                    None => {
                        eprintln!(
                            "moga-gpu: {id}: the project has no colour configuration, so its file is drawn by its tags"
                        );
                        None
                    }
                    Some((c, working)) => match c.input(space, working) {
                        Ok(i) => Some(Arc::new(i)),
                        Err(e) => {
                            eprintln!(
                                "moga-gpu: {id}: {}; its file is drawn by its tags",
                                e.message
                            );
                            None
                        }
                    },
                };
                if let Some(i) = &got {
                    self.by_key.insert(i.program.key(), i.clone());
                }
                self.resolved.insert(space.to_owned(), got.clone());
                got
            }
        }?;
        Some(Source {
            input: Some(InputRef {
                program: input.program.key(),
                camera: input.camera,
            }),
            ..Source::SRGB
        })
    }

    /// The config's conversion from the working space to `space` (a name, alias or role, without `ocio:`), for a
    /// layer's colour space transform that ends there (colour.md, "A colour space transform on a layer"). None when
    /// there is no config or it cannot convert into that space (said once): the layer draws without its transform,
    /// as `set_project_colour` refuses such a config before it is chosen.
    pub(crate) fn target(&mut self, space: &str) -> Option<Arc<Program>> {
        if let Some(p) = self.targets.get(space) {
            return p.clone();
        }
        let got = match &self.config {
            None => {
                eprintln!(
                    "moga-gpu: {CONFIG_SPACE}{space}: the project has no colour configuration, so the layer is drawn without its transform"
                );
                None
            }
            Some((c, working)) => match c.processor(working, space) {
                Ok(p) => Some(Arc::new(p.program())),
                Err(e) => {
                    eprintln!(
                        "moga-gpu: {CONFIG_SPACE}{space}: {}; the layer is drawn without its transform",
                        e.message
                    );
                    None
                }
            },
        };
        self.targets.insert(space.to_owned(), got.clone());
        got
    }

    /// The config's conversion from the working space through a display's view (docs/decisions/colour.md#views).
    pub(crate) fn view(&self, display: &str, view: &str) -> Result<Program, String> {
        let (c, working) = self
            .config
            .as_ref()
            .ok_or("the project has no colour configuration, so it has no displays or views")?;
        c.view_processor(working, display, view)
            .map(|p| p.program())
            .map_err(|e| e.message)
    }

    /// The input a [`InputRef::program`] names, while the config that made it is the one read.
    pub(crate) fn get(&self, program: u64) -> Option<&Arc<Input>> {
        self.by_key.get(&program)
    }
}
