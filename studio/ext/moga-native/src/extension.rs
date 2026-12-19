//! An extension's own view (`moga/extension`, docs/decisions/tool-panels.md): an NSH app of its own nested in the
//! Studio's, with its own QuickJS, limits and capabilities. It draws what it likes; all it can ask of MOGA goes through
//! one host call, `moga`, which is handed to the Studio as an event and answered with a command.
//!
//! A version of the code is loaded beside the one that shows and takes its place once the Studio says `show` (it
//! heard the version say it is ready), so code that does not start never takes away the version that works.

use std::{
    collections::HashMap,
    rc::Rc,
    sync::{
        Arc, Mutex,
        atomic::{AtomicU64, Ordering},
    },
    time::Duration,
};

use nsh_platform_macos::{
    AppOptions, AppView, Appearance, Bundle, ComponentContext, Components, FocusDirection, Limits,
    NativeComponent,
    objc2::{MainThreadMarker, rc::Retained},
    objc2_app_kit::{NSAutoresizingMaskOptions, NSView},
};
use serde::Deserialize;
use serde_json::{Value, json};

/// The one name an extension's code may call.
const CALL: &str = "moga";
/// Calls one version may have unanswered: code that asks in a loop is refused rather than kept in memory.
const MAX_CALLS: usize = 256;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Load {
    /// Which load this is: events and commands name it.
    n: u64,
    /// The extension's id, as NSH names an app.
    app: String,
    /// One module of TSX, importing only NSH's modules (ops/panel/build.ts).
    code: String,
    /// What NSH lets it do, as `nsh.json` `"capabilities"`.
    capabilities: Value,
    /// Where its `Storage` is kept.
    data_dir: String,
    memory_mb: usize,
    call_ms: u64,
}

type Calls = Arc<Mutex<HashMap<u64, nsh_engine::HostReply>>>;

struct Version {
    n: u64,
    view: Rc<AppView>,
    calls: Calls,
}
impl Drop for Version {
    fn drop(&mut self) {
        self.view.stop();
        self.view.view().removeFromSuperview();
    }
}

struct Extension {
    mtm: MainThreadMarker,
    context: ComponentContext,
    root: Retained<NSView>,
    shown: Option<Version>,
    next: Option<Version>,
    dark: bool,
    theme: Option<String>,
}

impl Extension {
    fn versions(&self) -> impl Iterator<Item = &Version> {
        self.shown.iter().chain(&self.next)
    }

    fn dress(&self, view: &AppView) {
        view.set_appearance(if self.dark {
            Appearance::Dark
        } else {
            Appearance::Light
        });
        if let Err(e) = view.set_theme_overrides(self.theme.as_deref()) {
            log::warn!("extension: the Studio's theme: {e}");
        }
    }

    fn load(&mut self, load: Load) {
        let n = load.n;
        self.next = None;
        if let Err(message) = self.start(load) {
            self.context
                .emit("failed", json!({ "n": n, "message": message }));
        }
    }

    fn start(&mut self, load: Load) -> Result<(), String> {
        let code = nsh_bundler::compile_module(
            "extension.tsx",
            &load.code,
            &[nsh_base::registry().into()],
        )?;
        // without a declaration NSH would let it do everything
        let bundle =
            Bundle::source(code).with_capabilities_json(Some(&load.capabilities.to_string()))?;
        let view = AppView::new(
            self.mtm,
            AppOptions {
                app_id: load.app,
                data_dir: Some(load.data_dir.into()),
                transparent: true,
                limits: Limits {
                    memory_bytes: load.memory_mb << 20,
                    call_budget: Duration::from_millis(load.call_ms),
                    ..Limits::default()
                },
                ..AppOptions::default()
            },
        );
        self.dress(&view);
        let calls: Calls = Calls::default();
        let (out, kept, ids, n) = (
            self.context.clone(),
            calls.clone(),
            AtomicU64::new(1),
            load.n,
        );
        view.host().handle(CALL, move |mut call| {
            let data = call.take_data();
            let Some(reply) = call.into_reply() else {
                return;
            };
            let id = ids.fetch_add(1, Ordering::Relaxed);
            let mut kept = kept.lock().unwrap_or_else(|e| e.into_inner());
            if kept.len() >= MAX_CALLS {
                return reply.reject(format!("{MAX_CALLS} calls are waiting already"));
            }
            kept.insert(id, reply);
            drop(kept);
            out.emit("call", json!({ "n": n, "id": id, "data": data }));
        });
        let inner = view.view();
        inner.setFrame(self.root.bounds());
        inner.setHidden(true);
        self.root.addSubview(&inner);
        view.load(bundle.into());
        self.next = Some(Version { n, view, calls });
        Ok(())
    }
}

impl NativeComponent for Extension {
    fn view(&self) -> Retained<NSView> {
        self.root.clone()
    }

    fn set_prop(&mut self, name: &str, value: Option<&Value>) {
        match name {
            "dark" => self.dark = value.and_then(Value::as_bool).unwrap_or(false),
            "theme" => self.theme = value.and_then(Value::as_str).map(str::to_owned),
            // it is taken as it is set, so `dark` and `theme` are written before it (extension-view.tsx)
            "load" => {
                let Some(value) = value.filter(|v| !v.is_null()) else {
                    return;
                };
                return match Load::deserialize(value) {
                    Ok(load) => self.load(load),
                    Err(e) => log::error!("extension: load: {e}"),
                };
            }
            _ => return,
        }
        for v in self.versions() {
            self.dress(&v.view);
        }
    }

    fn command(&mut self, name: &str, args: &Value) {
        let n = args["n"].as_u64();
        match name {
            // the version that said it is ready takes the place of the one before
            "show" => {
                if let Some(next) = self.next.take_if(|v| Some(v.n) == n) {
                    next.view.view().setHidden(false);
                    self.shown = Some(next);
                }
            }
            "drop" => drop(self.next.take_if(|v| Some(v.n) == n)),
            "answer" => {
                let reply = self.versions().find(|v| Some(v.n) == n).and_then(|v| {
                    v.calls
                        .lock()
                        .unwrap_or_else(|e| e.into_inner())
                        .remove(&args["id"].as_u64()?)
                });
                let Some(reply) = reply else { return };
                match args["error"].as_str() {
                    Some(e) => reply.reject(e),
                    None => reply.resolve(args["value"].clone()),
                }
            }
            "send" => {
                for v in self.versions() {
                    if let Err(e) = v.view.host().send(
                        args["name"].as_str().unwrap_or_default(),
                        args["data"].clone(),
                    ) {
                        log::warn!("extension: send: {e}");
                    }
                }
            }
            _ => {}
        }
    }

    /// Tab, or the Studio, came to the view: the keyboard goes to the extension's own.
    fn focus(&mut self, _direction: FocusDirection) -> bool {
        let Some(shown) = &self.shown else {
            return false;
        };
        let container = shown.view.view();
        let Some(window) = container.window() else {
            return false;
        };
        container
            .subviews()
            .iter()
            .find(|v| v.acceptsFirstResponder())
            .is_some_and(|v| window.makeFirstResponder(Some(&v)))
    }
}

pub fn register(components: &Components) {
    components.register(
        "moga/extension",
        Rc::new(|context: ComponentContext| -> Box<dyn NativeComponent> {
            let mtm = MainThreadMarker::new().expect("components are made on the main thread");
            let root = NSView::new(mtm);
            root.setAutoresizesSubviews(true);
            root.setAutoresizingMask(
                NSAutoresizingMaskOptions::ViewWidthSizable
                    | NSAutoresizingMaskOptions::ViewHeightSizable,
            );
            Box::new(Extension {
                mtm,
                context,
                root,
                shown: None,
                next: None,
                dark: false,
                theme: None,
            })
        }),
    );
}
