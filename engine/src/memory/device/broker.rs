//! This process as a client of the device's broker (`docs/decisions/frame-supply.md#broker`; `ops/broker/client.ts` is
//! the Node processes' side). The account's thread asks for a larger grant and goes on; the answer wakes it. With no
//! broker, or one that does not answer, the account in files decides, and it goes on looking for one.
use super::super::{Class, Ledger};
use super::MIB;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// How often a process without a broker looks for one.
const LOOK: Duration = Duration::from_millis(250);
/// A broker answers in under a millisecond. One silent for this long is stuck, and is looked at again after [`AGAIN`].
const STUCK: Duration = Duration::from_secs(2);
const AGAIN: Duration = Duration::from_secs(30);
/// What was asked back and not given in this time is asked of others too, and here once more (`PATIENCE_MS` in
/// `ops/broker/process.ts`): it is owed no longer.
const PATIENCE: Duration = Duration::from_secs(1);
/// The longest line of the protocol.
const LONGEST: u64 = 64 << 10;

/// The broker's classes (`ops/memory-classes.ts`), most pressing first.
const NAMES: [&str; 5] = ["now", "ahead", "asked", "later", "upkeep"];
pub(super) const NOW: usize = 0;
// sched: exempt a class, not a budget
pub(super) const AHEAD: usize = 1;
pub(super) const ASKED: usize = 2;
pub(super) const LATER: usize = 3;
const UPKEEP: usize = 4;
/// MiB by class.
type Held = [u64; 5];

/// What `ledger` holds of `total` granted, by class. What is granted and not used yet is there to be given back, but
/// for the first `least`, which is of class `firm`.
pub(super) fn split(ledger: &Ledger, total: u64, least: u64, firm: usize) -> Held {
    let mib = |classes: &[Class]| {
        let bytes: u64 = classes.iter().map(|c| ledger.held(*c)).sum();
        bytes.div_ceil(MIB)
    };
    let mut held = [
        mib(&[Class::Now]),
        mib(&[Class::Ahead]),
        mib(&[Class::Asked]),
        0,
        mib(&[Class::Upkeep]),
    ];
    // the rest of the sum, so that rounding adds nothing
    held[LATER] = ledger
        .used()
        .div_ceil(MIB)
        .saturating_sub(held.iter().sum());
    let unused = (total / MIB).saturating_sub(held.iter().sum());
    let kept: u64 = held[..LATER].iter().sum();
    let kept = (least / MIB).saturating_sub(kept).min(unused);
    held[firm] += kept;
    held[LATER] += unused - kept;
    held
}

#[derive(serde::Deserialize)]
struct Said {
    op: String,
    #[serde(default)]
    id: u64,
    #[serde(default)]
    class: String,
    #[serde(default)]
    mib: u64,
}

#[derive(Default)]
struct Inbox {
    said: Mutex<Vec<Said>>,
    closed: AtomicBool,
}

struct Link {
    stream: Arc<stream::Stream>,
    inbox: Arc<Inbox>,
    reader: Option<std::thread::JoinHandle<()>>,
}

impl Link {
    fn open(channel: &str, wake: Arc<dyn Fn() + Send + Sync>) -> std::io::Result<Self> {
        let stream = Arc::new(stream::Stream::connect(channel)?);
        let inbox = Arc::new(Inbox::default());
        let reader = {
            let (stream, inbox) = (stream.clone(), inbox.clone());
            // sched: exempt it waits for the broker's words and holds nothing
            std::thread::Builder::new()
                .name("moga-broker".into())
                .spawn(move || {
                    let mut lines = BufReader::new(&*stream);
                    let mut line = String::new();
                    while !inbox.closed.load(Ordering::Acquire) {
                        line.clear();
                        let read = std::io::Read::take(&mut lines, LONGEST).read_line(&mut line);
                        if !matches!(read, Ok(n) if n > 0) {
                            break;
                        }
                        let Ok(said) = serde_json::from_str::<Said>(&line) else {
                            break;
                        };
                        inbox
                            .said
                            .lock()
                            .unwrap_or_else(|e| e.into_inner())
                            .push(said);
                        wake();
                    }
                    inbox.closed.store(true, Ordering::Release);
                    wake();
                })?
        };
        Ok(Self {
            stream,
            inbox,
            reader: Some(reader),
        })
    }
}

impl Drop for Link {
    fn drop(&mut self) {
        self.inbox.closed.store(true, Ordering::Release);
        if let Some(reader) = self.reader.take() {
            self.stream.close(&|| reader.is_finished());
            let _ = reader.join();
        }
    }
}

struct Ask {
    id: u64,
    class: usize,
    at: Instant,
    /// it was told to wait
    waits: bool,
}

/// What this process is in the account.
pub(super) struct Role {
    pub what: &'static str,
    /// the least it can run on, and the most it uses, in MiB
    pub least: u64,
    pub most: u64,
}

pub(super) struct Broker {
    /// `<MOGA home>/serve/broker.json`
    file: PathBuf,
    wake: Arc<dyn Fn() + Send + Sync>,
    link: Option<Link>,
    look: Option<Instant>,
    since: Instant,
    welcome: bool,
    ids: u64,
    ask: Option<Ask>,
    /// what the broker has on its book for this process, and what it was last told is held
    lent: Held,
    told: Held,
    /// asked back and not given yet
    owed: Vec<(u64, Instant)>,
    asked: Option<Instant>,
}

impl Broker {
    /// `wake` is called whenever the broker has said something.
    pub fn new(home: &Path, wake: Arc<dyn Fn() + Send + Sync>) -> Self {
        Self {
            file: home.join("serve").join("broker.json"),
            wake,
            link: None,
            look: None,
            since: Instant::now(),
            welcome: false,
            ids: 0,
            ask: None,
            lent: [0; 5],
            told: [0; 5],
            owed: Vec::new(),
            asked: None,
        }
    }

    /// Whether a broker lends to this process now.
    pub fn on(&self) -> bool {
        self.welcome
    }

    /// Whether one has been told what is held and has not answered yet: what is held is not to grow meanwhile.
    pub fn greeting(&self) -> bool {
        self.link.is_some() && !self.welcome
    }

    /// When something was asked back since the last look.
    pub fn asked(&mut self) -> Option<Instant> {
        self.asked.take()
    }

    /// MiB asked back and not given yet.
    pub fn owed(&mut self) -> u64 {
        self.owed.retain(|(_, at)| at.elapsed() < PATIENCE);
        self.owed.iter().map(|(mib, _)| mib).sum()
    }

    /// Takes what the broker said: MiB lent, to be added to what is granted. Looks for a broker when there is none,
    /// and says to it that `held` is.
    pub fn hear(&mut self, role: &Role, held: Held) -> u64 {
        let silent = |at: Instant| at.elapsed() > STUCK;
        if (self.link.is_some() && !self.welcome && silent(self.since))
            || self.ask.as_ref().is_some_and(|a| !a.waits && silent(a.at))
        {
            self.lost();
            self.look = Some(Instant::now() + AGAIN);
        }
        let mut lent = 0;
        let said = self.link.as_ref().map(|link| {
            let closed = link.inbox.closed.load(Ordering::Acquire);
            let mut said = link.inbox.said.lock().unwrap_or_else(|e| e.into_inner());
            (std::mem::take(&mut *said), closed)
        });
        if let Some((said, closed)) = said {
            for m in said {
                lent += self.heard(m);
            }
            if closed {
                self.lost();
            }
        }
        // what it lent as it went is in `held` at the next look
        if self.link.is_none() && lent == 0 && self.look.is_none_or(|at| Instant::now() >= at) {
            self.look = Some(Instant::now() + LOOK);
            self.connect(role, held);
        }
        lent
    }

    fn heard(&mut self, m: Said) -> u64 {
        let class = NAMES.iter().position(|n| *n == m.class);
        match (m.op.as_str(), class) {
            ("welcome", _) => self.welcome = true,
            ("lent", Some(class)) => {
                if self.ask.as_ref().is_some_and(|a| a.id == m.id) {
                    self.ask = None;
                    self.lent[class] += m.mib;
                    return m.mib;
                }
                // for an ask given up meanwhile
                self.say(&[back(class, m.mib)]);
            }
            ("wait" | "never", _) => {
                if let Some(ask) = self.ask.as_mut().filter(|a| a.id == m.id) {
                    ask.waits = true;
                }
            }
            ("give", _) => {
                self.owed.push((m.mib, Instant::now()));
                self.asked = Some(Instant::now());
            }
            _ => {}
        }
        0
    }

    fn connect(&mut self, role: &Role, held: Held) {
        #[derive(serde::Deserialize)]
        struct Where {
            channel: String,
        }
        let Some(at) = std::fs::read(&self.file)
            .ok()
            .and_then(|text| serde_json::from_slice::<Where>(&text).ok())
        else {
            return;
        };
        let Ok(link) = Link::open(&at.channel, self.wake.clone()) else {
            return;
        };
        self.link = Some(link);
        self.since = Instant::now();
        self.lent = held;
        self.told = held;
        #[cfg(unix)]
        let parent = Some(std::os::unix::process::parent_id());
        #[cfg(not(unix))]
        let parent = None::<u32>;
        let mut hello = serde_json::json!({
            "op": "hello", "speaks": [1, 1], "pid": std::process::id(), "role": role.what,
            "least": role.least, "most": role.most, "holds": by_name(held),
        });
        if let Some(parent) = parent {
            hello["parent"] = parent.into();
        }
        self.say(&[hello]);
    }

    /// Asks for `mib` more of `class`, or for less where there is less. One ask stands at a time.
    pub fn ask(&mut self, class: usize, mib: u64, least: u64) {
        match &self.ask {
            Some(ask) if ask.class <= class => return,
            Some(_) => self.drop_ask(),
            None => {}
        }
        self.ids += 1;
        self.ask = Some(Ask {
            id: self.ids,
            class,
            at: Instant::now(),
            waits: false,
        });
        self.say(&[serde_json::json!({
            "op": "ask", "id": self.ids, "class": NAMES[class], "mib": mib, "least": least.min(mib),
        })]);
    }

    /// Nothing more is wanted.
    pub fn drop_ask(&mut self) {
        if let Some(ask) = self.ask.take() {
            self.say(&[serde_json::json!({ "op": "drop", "id": ask.id })]);
        }
    }

    /// Brings the broker's book to `held`: what went is given back, the least pressing first, and what is of another
    /// class now is moved.
    pub fn holds(&mut self, held: Held) {
        if !self.welcome {
            return;
        }
        let mut says = Vec::new();
        let sum = |h: &Held| h.iter().sum::<u64>();
        let mut gone = sum(&self.lent).saturating_sub(sum(&held));
        let mut given = gone;
        for class in (NOW..=UPKEEP).rev() {
            let mib = gone.min(self.lent[class]);
            if mib > 0 {
                gone -= mib;
                self.lent[class] -= mib;
                says.push(back(class, mib));
            }
        }
        for (owed, _) in &mut self.owed {
            let mib = given.min(*owed);
            *owed -= mib;
            given -= mib;
        }
        self.owed.retain(|(mib, _)| *mib > 0);
        for from in NOW..=UPKEEP {
            for (to, &wants) in held.iter().enumerate() {
                let mib = self.lent[from]
                    .saturating_sub(held[from])
                    .min(wants.saturating_sub(self.lent[to]));
                if mib > 0 {
                    self.lent[from] -= mib;
                    self.lent[to] += mib;
                    says.push(serde_json::json!({
                        "op": "moved", "from": NAMES[from], "to": NAMES[to], "mib": mib,
                    }));
                }
            }
        }
        if !says.is_empty() || held != self.told {
            self.told = held;
            says.push(serde_json::json!({ "op": "holds", "holds": by_name(held) }));
            self.say(&says);
        }
    }

    fn say(&mut self, all: &[serde_json::Value]) {
        let Some(link) = &self.link else {
            return;
        };
        let text: String = all.iter().map(|m| format!("{m}\n")).collect();
        // the next look finds it closed
        if (&*link.stream).write_all(text.as_bytes()).is_err() {
            link.inbox.closed.store(true, Ordering::Release);
        }
    }

    /// The broker is gone: what is granted stays granted, by its files, and is said to the next one.
    fn lost(&mut self) {
        self.link = None;
        self.welcome = false;
        self.ask = None;
        self.owed.clear();
    }
}

fn back(class: usize, mib: u64) -> serde_json::Value {
    serde_json::json!({ "op": "back", "class": NAMES[class], "mib": mib })
}

fn by_name(held: Held) -> serde_json::Value {
    NAMES
        .iter()
        .zip(held)
        .map(|(name, mib)| (name.to_string(), mib.into()))
        .collect::<serde_json::Map<_, _>>()
        .into()
}

#[cfg(unix)]
mod stream {
    use std::io::{Read, Result, Write};
    use std::os::unix::net::UnixStream;

    pub struct Stream(UnixStream);

    impl Stream {
        pub fn connect(channel: &str) -> Result<Self> {
            let stream = UnixStream::connect(channel)?;
            // a broker that reads nothing is one that is gone
            stream.set_write_timeout(Some(super::STUCK))?;
            Ok(Self(stream))
        }

        /// Ends the read under way; `over` says that it has.
        pub fn close(&self, _over: &dyn Fn() -> bool) {
            let _ = self.0.shutdown(std::net::Shutdown::Both);
        }
    }

    impl Read for &Stream {
        fn read(&mut self, buf: &mut [u8]) -> Result<usize> {
            (&self.0).read(buf)
        }
    }

    impl Write for &Stream {
        fn write(&mut self, buf: &[u8]) -> Result<usize> {
            (&self.0).write(buf)
        }
        fn flush(&mut self) -> Result<()> {
            Ok(())
        }
    }
}

/// A named pipe read and written at once: a handle opened without `FILE_FLAG_OVERLAPPED` does one at a time, and a
/// write would wait for the read under way.
#[cfg(windows)]
mod stream {
    use std::fs::{File, OpenOptions};
    use std::io::{Error, ErrorKind, Read, Result, Write};
    use std::os::windows::fs::OpenOptionsExt;
    use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
    use windows::Win32::Foundation::{ERROR_BROKEN_PIPE, ERROR_IO_PENDING, HANDLE, WAIT_OBJECT_0};
    use windows::Win32::Storage::FileSystem::{FILE_FLAG_OVERLAPPED, ReadFile, WriteFile};
    use windows::Win32::System::IO::{CancelIoEx, GetOverlappedResult, OVERLAPPED};
    use windows::Win32::System::Threading::{CreateEventW, INFINITE, WaitForSingleObject};

    pub struct Stream(File);

    impl Stream {
        pub fn connect(channel: &str) -> Result<Self> {
            OpenOptions::new()
                .read(true)
                .write(true)
                .custom_flags(FILE_FLAG_OVERLAPPED.0)
                .open(channel)
                .map(Self)
        }

        fn handle(&self) -> HANDLE {
            HANDLE(self.0.as_raw_handle())
        }

        /// Ends the read under way; `over` says that it has. One that had not begun yet is cancelled by the next try.
        pub fn close(&self, over: &dyn Fn() -> bool) {
            while !over() {
                // SAFETY: the handle is open for as long as `self`; every operation on it is this process's own.
                let _ = unsafe { CancelIoEx(self.handle(), None) };
                std::thread::sleep(std::time::Duration::from_millis(1));
            }
        }

        /// Runs one operation to its end, at most `ms`.
        fn run(
            &self,
            ms: u32,
            begin: impl FnOnce(HANDLE, *mut OVERLAPPED) -> windows::core::Result<()>,
        ) -> Result<usize> {
            // SAFETY: a new event of this process, closed by `event`.
            let event = unsafe { CreateEventW(None, true, false, None) }.map_err(Error::from)?;
            // SAFETY: `event` is the handle just made, owned by nothing else.
            let _event = unsafe { OwnedHandle::from_raw_handle(event.0) };
            let mut op = OVERLAPPED {
                hEvent: event,
                ..Default::default()
            };
            let handle = self.handle();
            match begin(handle, &mut op) {
                Err(e) if e.code() != ERROR_IO_PENDING.to_hresult() => {
                    return if e.code() == ERROR_BROKEN_PIPE.to_hresult() {
                        Ok(0)
                    } else {
                        Err(e.into())
                    };
                }
                _ => {}
            }
            // SAFETY: `event` lives until this returns.
            let late = unsafe { WaitForSingleObject(event, ms) } != WAIT_OBJECT_0;
            if late {
                // SAFETY: `op` is the operation begun above.
                let _ = unsafe { CancelIoEx(handle, Some(&op)) };
            }
            let mut n = 0;
            // SAFETY: waits until the operation is over, so `op` and the caller's buffer outlive it.
            let done = unsafe { GetOverlappedResult(handle, &op, &mut n, true) };
            match done {
                Ok(()) => Ok(n as usize),
                Err(_) if late => Err(ErrorKind::TimedOut.into()),
                Err(e) if e.code() == ERROR_BROKEN_PIPE.to_hresult() => Ok(0),
                Err(e) => Err(e.into()),
            }
        }
    }

    impl Read for &Stream {
        fn read(&mut self, buf: &mut [u8]) -> Result<usize> {
            // SAFETY: `run` returns only once the operation is over, so `buf` and `op` outlive it.
            self.run(INFINITE, |handle, op| unsafe {
                ReadFile(handle, Some(buf), None, Some(op))
            })
        }
    }

    impl Write for &Stream {
        fn write(&mut self, buf: &[u8]) -> Result<usize> {
            // SAFETY: as in `read`.
            self.run(super::STUCK.as_millis() as u32, |handle, op| unsafe {
                WriteFile(handle, Some(buf), None, Some(op))
            })
        }
        fn flush(&mut self) -> Result<()> {
            Ok(())
        }
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::super::*;
    use super::*;
    use std::os::unix::net::{UnixListener, UnixStream};

    /// A broker for one client: it lends what is free, once what it asked back has come.
    struct Lender {
        home: PathBuf,
        listener: UnixListener,
    }

    struct Book {
        lines: BufReader<UnixStream>,
        /// a line half read when the wait for it ended
        line: String,
        out: UnixStream,
        lent: Held,
        held: Held,
        free: u64,
        waits: Option<(u64, usize, u64, u64)>,
        moves: u64,
    }

    impl Lender {
        fn new(name: &str) -> Self {
            let home = std::env::temp_dir().join(format!(
                "moga-b-{}-{name}-{}",
                std::process::id(),
                now_ms()
            ));
            std::fs::create_dir_all(home.join("serve")).unwrap();
            let channel = home.join("s");
            let listener = UnixListener::bind(&channel).unwrap();
            let at = serde_json::json!({ "term": 1, "channel": channel });
            std::fs::write(home.join("serve/broker.json"), at.to_string()).unwrap();
            Self { home, listener }
        }

        fn accept(&self, free: u64) -> Book {
            let out = self.listener.accept().unwrap().0;
            out.set_read_timeout(Some(Duration::from_millis(5)))
                .unwrap();
            Book {
                lines: BufReader::new(out.try_clone().unwrap()),
                line: String::new(),
                out,
                lent: [0; 5],
                held: [0; 5],
                free,
                waits: None,
                moves: 0,
            }
        }
    }

    impl Drop for Lender {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.home);
        }
    }

    impl Book {
        fn send(&mut self, m: serde_json::Value) {
            self.out.write_all(format!("{m}\n").as_bytes()).unwrap();
        }

        /// Hears one message and answers it: false when there was none.
        fn step(&mut self) -> bool {
            if self.lines.read_line(&mut self.line).is_err() || self.line.is_empty() {
                return false;
            }
            let line = std::mem::take(&mut self.line);
            let m: serde_json::Value = serde_json::from_str(&line).unwrap();
            let class = |key: &str| NAMES.iter().position(|n| Some(*n) == m[key].as_str());
            let mib = m["mib"].as_u64().unwrap_or(0);
            let holds = |m: &serde_json::Value| NAMES.map(|n| m["holds"][n].as_u64().unwrap());
            match m["op"].as_str().unwrap() {
                "hello" => {
                    self.held = holds(&m);
                    self.lent = self.held;
                    self.send(serde_json::json!({ "op": "welcome", "version": 1, "term": 1, "budget": 0 }));
                }
                "ask" => {
                    assert!(self.waits.is_none(), "one ask at a time");
                    let least = m["least"].as_u64().unwrap();
                    self.waits = Some((
                        m["id"].as_u64().unwrap(),
                        class("class").unwrap(),
                        mib,
                        least,
                    ));
                }
                "drop" => self.waits = None,
                "back" => {
                    let class = class("class").unwrap();
                    assert!(self.lent[class] >= mib, "given back and never lent: {line}");
                    self.lent[class] -= mib;
                    self.free += mib;
                }
                "moved" => {
                    let from = class("from").unwrap();
                    assert!(self.lent[from] >= mib, "moved and never lent: {line}");
                    self.lent[from] -= mib;
                    self.lent[class("to").unwrap()] += mib;
                    self.moves += 1;
                }
                "holds" => self.held = holds(&m),
                op => panic!("{op}"),
            }
            self.lend();
            true
        }

        fn lend(&mut self) {
            let Some((id, class, mib, least)) = self.waits else {
                return;
            };
            if self.free < least {
                self.send(serde_json::json!({ "op": "wait", "id": id }));
                return;
            }
            let mib = mib.min(self.free);
            self.free -= mib;
            self.lent[class] += mib;
            self.waits = None;
            self.send(serde_json::json!({ "op": "lent", "id": id, "class": NAMES[class], "mib": mib, "term": 1 }));
        }

        fn until(&mut self, what: &str, mut done: impl FnMut(&mut Self) -> bool) {
            let end = Instant::now() + Duration::from_secs(20);
            while !done(self) {
                assert!(
                    Instant::now() < end,
                    "{what}: lent {:?}, free {}",
                    self.lent,
                    self.free
                );
                self.step();
            }
        }

        fn sum(&self) -> u64 {
            self.lent.iter().sum()
        }
    }

    /// Fills the ledger with frames for later up to its budget, and lets go of what is past it.
    fn fill(ledger: &Arc<Ledger>, frames: &mut Vec<crate::memory::Charge>) {
        while ledger.over() && frames.pop().is_some() {}
        while ledger.used() + 32 * MIB <= ledger.budget() {
            frames.push(ledger.charge(Class::Later, 32 * MIB));
        }
    }

    #[test]
    fn a_window_is_lent_what_there_is_gives_back_what_is_asked_and_goes_on_without_a_broker() {
        let lender = Lender::new("window");
        let ledger = Arc::new(Ledger::new(0));
        let pool = 6144;
        let device = Device::start(ledger.clone(), &lender.home, pool * MIB, "window");
        let mut book = lender.accept(3072);
        let mut frames = Vec::new();
        let frame = ledger.charge(Class::Now, 100 * MIB);
        book.until("it is lent all there is", |b| {
            fill(&ledger, &mut frames);
            b.free == 0
        });
        let most = book.sum();
        // a job elsewhere wants a GiB
        book.send(
            serde_json::json!({ "op": "give", "class": "later", "mib": 1024, "for": "asked" }),
        );
        book.until("it gives", |b| {
            fill(&ledger, &mut frames);
            b.free >= 1024
        });
        book.free = 0;
        assert!(ledger.budget() <= (most - 1024) * MIB);
        // it does not ask for it again at once, and what it says it holds is what it was lent
        for _ in 0..200 {
            fill(&ledger, &mut frames);
            book.step();
        }
        assert!(book.waits.is_none());
        assert_eq!(book.held, book.lent);
        assert!(book.held[NOW] >= 100 && book.moves > 0);
        drop(frame);
        // the broker dies: what was lent stays, by the files, and the next is told of it
        let had = ledger.budget();
        drop(book);
        std::thread::sleep(Duration::from_millis(50));
        assert_eq!(ledger.budget(), had);
        let mut book = lender.accept(0);
        book.until("the next is told", |b| b.sum() >= had / MIB);
        drop(device);
        assert_eq!(ledger.budget(), 0);
    }

    /// Frames of every class come and go, the broker asks back, lends little or nothing and dies, in any order: what is
    /// held for later never outgrows what was lent, and the book is the sum of what it lent and got back.
    #[test]
    fn the_brokers_book_and_the_grants_agree_whatever_happens() {
        let seed: u64 = std::env::var("SEED").map_or(2102, |s| s.parse().unwrap());
        let mut state = seed;
        let mut random = move |n: u64| {
            state = state
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            (state >> 33) % n
        };
        let lender = Lender::new("monkey");
        let dir = lender.home.join("memory");
        let ledger = Arc::new(Ledger::new(0));
        let mut grants = admission::Grants::default();
        grants.broker = Some(Broker::new(&lender.home, Arc::new(|| {})));
        let mut held: Vec<crate::memory::Charge> = Vec::new();
        let mut book: Option<Book> = None;
        let mut lent = 0;
        for step in 0..500 {
            match random(12) {
                0..4 => fill(&ledger, &mut held),
                4 | 5 => {
                    let class = [Class::Now, Class::Ahead, Class::Layers][random(3) as usize];
                    held.push(ledger.charge(class, random(200 * MIB)));
                }
                6 | 7 if !held.is_empty() => {
                    let left = held.len() / 2;
                    held.truncate(left);
                }
                8 => {
                    if let Some(book) = &mut book {
                        let mib = random(book.lent[LATER].min(512) + 1);
                        book.send(serde_json::json!({ "op": "give", "class": "later", "mib": mib, "for": "asked" }));
                    }
                }
                9 => {
                    if let Some(book) = &mut book {
                        book.free = random(2048);
                        book.lend();
                    }
                }
                10 if random(20) == 0 => {
                    book = None;
                    // it is looked for again after a moment
                    std::thread::sleep(super::LOOK);
                }
                11 => grants.nobody_asked(),
                _ => {}
            }
            grants.refresh(&ledger, &dir, 6144 * MIB, None);
            if book.is_none() {
                lender.listener.set_nonblocking(true).unwrap();
                if let Ok((s, _)) = lender.listener.accept() {
                    s.set_nonblocking(false).unwrap();
                    s.set_read_timeout(Some(Duration::from_millis(1))).unwrap();
                    book = Some(Book {
                        lines: BufReader::new(s.try_clone().unwrap()),
                        line: String::new(),
                        out: s,
                        lent: [0; 5],
                        held: [0; 5],
                        free: random(1024),
                        waits: None,
                        moves: 0,
                    });
                }
            }
            let Some(book) = &mut book else { continue };
            while book.step() {}
            if step % 10 == 0 {
                // nothing is on its way any more
                let mut quiet = 0;
                while quiet < 3 {
                    std::thread::sleep(Duration::from_millis(1));
                    grants.refresh(&ledger, &dir, 6144 * MIB, None);
                    quiet = if book.step() { 0 } else { quiet + 1 };
                }
                let held = book.held.iter().sum::<u64>();
                let what = format!("SEED={seed} step {step}: {:?} {:?}", book.held, book.lent);
                assert!(held >= book.sum(), "{what}");
                // more is only what is past every grant
                if ledger.used() <= grants.total() {
                    assert_eq!([held, book.sum()], [grants.total() / MIB; 2], "{what}");
                }
            }
            lent = lent.max(book.sum());
        }
        assert!(lent >= 1024, "lent {lent} MiB at most");
    }
}
