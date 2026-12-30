//! Room kept for Chromium's memory allocator on macOS, before the process has a second thread.
//!
//! CEF's framework puts its own allocator (PartitionAlloc) first in the system's list of malloc zones as it loads. In a
//! process that has not prepared for it, that takes the system's own zone out of the list for a moment, and a thread
//! that frees something just then finds no owner for it: the process ends (Chromium's
//! `allocator_shim_override_apple_default_zone.h` says so where it does it). moga-gpu loads CEF at the first page it has
//! to draw, with the decoders' and the system's threads running, and about one still in 500 ended so (#2379).
//!
//! Chromium's own programs avoid it by placing a stand-in first while they have one thread
//! (`base/allocator/early_zone_registration_apple.cc`): it hands every allocation on to the system's zone and owns
//! nothing. The framework knows it by its name and puts its own zone in its place, and the system's never leaves the
//! list. This does the same.

use std::ffi::{CStr, c_char, c_int, c_uint, c_void};
use std::sync::atomic::{AtomicPtr, Ordering};

use libc::{
    malloc_zone_calloc, malloc_zone_free, malloc_zone_malloc, malloc_zone_realloc, malloc_zone_t,
    malloc_zone_valloc,
};

/// The name the framework looks for.
const NAME: &CStr = c"DelegatingDefaultZoneForPartitionAlloc";
/// The zone interface that ends with `reinit_lock`: what comes after it is not given.
const VERSION: c_uint = 9;

/// `struct _malloc_zone_t` of <malloc/malloc.h>, up to what [`VERSION`] reads.
#[repr(C)]
struct Zone {
    reserved: [*mut c_void; 2],
    size: extern "C" fn(*mut malloc_zone_t, *const c_void) -> usize,
    malloc: extern "C" fn(*mut malloc_zone_t, usize) -> *mut c_void,
    calloc: extern "C" fn(*mut malloc_zone_t, usize, usize) -> *mut c_void,
    valloc: extern "C" fn(*mut malloc_zone_t, usize) -> *mut c_void,
    free: extern "C" fn(*mut malloc_zone_t, *mut c_void),
    realloc: extern "C" fn(*mut malloc_zone_t, *mut c_void, usize) -> *mut c_void,
    destroy: Option<extern "C" fn(*mut malloc_zone_t)>,
    zone_name: *const c_char,
    batch_malloc: extern "C" fn(*mut malloc_zone_t, usize, *mut *mut c_void, c_uint) -> c_uint,
    batch_free: extern "C" fn(*mut malloc_zone_t, *mut *mut c_void, c_uint),
    introspect: *const Introspection,
    version: c_uint,
    memalign: extern "C" fn(*mut malloc_zone_t, usize, usize) -> *mut c_void,
    free_definite_size: extern "C" fn(*mut malloc_zone_t, *mut c_void, usize),
    pressure_relief: extern "C" fn(*mut malloc_zone_t, usize) -> usize,
    /// what later versions add, for a reader that does not look at `version`
    later: [*mut c_void; 8],
}

/// `struct malloc_introspection_t` of <malloc/malloc.h>, up to what [`VERSION`] reads.
#[repr(C)]
struct Introspection {
    enumerator:
        extern "C" fn(c_uint, *mut c_void, c_uint, usize, *const c_void, *const c_void) -> c_int,
    good_size: extern "C" fn(*mut malloc_zone_t, usize) -> usize,
    check: extern "C" fn(*mut malloc_zone_t) -> c_int,
    print: extern "C" fn(*mut malloc_zone_t, c_int),
    log: extern "C" fn(*mut malloc_zone_t, *mut c_void),
    force_lock: extern "C" fn(*mut malloc_zone_t),
    force_unlock: extern "C" fn(*mut malloc_zone_t),
    statistics: extern "C" fn(*mut malloc_zone_t, *mut c_void),
    zone_locked: extern "C" fn(*mut malloc_zone_t) -> c_int,
    enable_discharge_checking: extern "C" fn(*mut malloc_zone_t) -> c_int,
    disable_discharge_checking: extern "C" fn(*mut malloc_zone_t),
    discharge: extern "C" fn(*mut malloc_zone_t, *mut c_void),
    enumerate_discharged_pointers: *const c_void,
    reinit_lock: extern "C" fn(*mut malloc_zone_t),
    later: [*mut c_void; 4],
}

// SAFETY: written once, before there is a second thread, and only read after.
unsafe impl Sync for Zone {}
// SAFETY: as above.
unsafe impl Sync for Introspection {}

unsafe extern "C" {
    fn malloc_get_all_zones(
        task: c_uint,
        reader: *const c_void,
        zones: *mut *mut *mut malloc_zone_t,
        count: *mut c_uint,
    ) -> c_int;
    fn malloc_default_purgeable_zone() -> *mut malloc_zone_t;
    fn malloc_zone_register(zone: *mut malloc_zone_t);
    fn malloc_zone_unregister(zone: *mut malloc_zone_t);
    fn malloc_zone_memalign(zone: *mut malloc_zone_t, align: usize, size: usize) -> *mut c_void;
    fn malloc_zone_batch_malloc(
        zone: *mut malloc_zone_t,
        size: usize,
        results: *mut *mut c_void,
        wanted: c_uint,
    ) -> c_uint;
    fn malloc_zone_batch_free(zone: *mut malloc_zone_t, freed: *mut *mut c_void, count: c_uint);
}

/// The zone that was first: the system's.
static SYSTEM: AtomicPtr<malloc_zone_t> = AtomicPtr::new(std::ptr::null_mut());
fn system() -> *mut malloc_zone_t {
    SYSTEM.load(Ordering::Relaxed)
}

// Allocations, and frees of a caller that names the zone itself, go to the system's zone.
//
// SAFETY of the calls below: `system()` is a registered zone for the life of the process, and what else is passed is
// what malloc's own caller gave.
extern "C" fn malloc(_: *mut malloc_zone_t, size: usize) -> *mut c_void {
    unsafe { malloc_zone_malloc(system(), size) }
}
extern "C" fn calloc(_: *mut malloc_zone_t, count: usize, size: usize) -> *mut c_void {
    unsafe { malloc_zone_calloc(system(), count, size) }
}
extern "C" fn valloc(_: *mut malloc_zone_t, size: usize) -> *mut c_void {
    unsafe { malloc_zone_valloc(system(), size) }
}
extern "C" fn realloc(_: *mut malloc_zone_t, at: *mut c_void, size: usize) -> *mut c_void {
    unsafe { malloc_zone_realloc(system(), at, size) }
}
extern "C" fn memalign(_: *mut malloc_zone_t, align: usize, size: usize) -> *mut c_void {
    unsafe { malloc_zone_memalign(system(), align, size) }
}
extern "C" fn batch_malloc(
    _: *mut malloc_zone_t,
    size: usize,
    results: *mut *mut c_void,
    wanted: c_uint,
) -> c_uint {
    unsafe { malloc_zone_batch_malloc(system(), size, results, wanted) }
}
extern "C" fn free(_: *mut malloc_zone_t, at: *mut c_void) {
    unsafe { malloc_zone_free(system(), at) }
}
extern "C" fn free_definite_size(_: *mut malloc_zone_t, at: *mut c_void, _: usize) {
    unsafe { malloc_zone_free(system(), at) }
}
extern "C" fn batch_free(_: *mut malloc_zone_t, freed: *mut *mut c_void, count: c_uint) {
    unsafe { malloc_zone_batch_free(system(), freed, count) }
}
extern "C" fn good_size(_: *mut malloc_zone_t, size: usize) -> usize {
    // not `malloc_good_size`, which asks the first zone: this one
    // SAFETY: every zone begins with the fields of `Zone`, and the system's has its introspection.
    unsafe {
        let of = &*(*system().cast::<Zone>()).introspect;
        (of.good_size)(system(), size)
    }
}

// It owns nothing: `free` asks each zone in turn, and goes on to the system's.
extern "C" fn size(_: *mut malloc_zone_t, _: *const c_void) -> usize {
    0
}
extern "C" fn relief(_: *mut malloc_zone_t, _: usize) -> usize {
    0
}
extern "C" fn enumerator(
    _: c_uint,
    _: *mut c_void,
    _: c_uint,
    _: usize,
    _: *const c_void,
    _: *const c_void,
) -> c_int {
    0
}
extern "C" fn check(_: *mut malloc_zone_t) -> c_int {
    1
}
extern "C" fn print(_: *mut malloc_zone_t, _: c_int) {}
extern "C" fn log(_: *mut malloc_zone_t, _: *mut c_void) {}
extern "C" fn nothing(_: *mut malloc_zone_t) {}
/// (`malloc_statistics_t` comes zeroed.)
extern "C" fn statistics(_: *mut malloc_zone_t, _: *mut c_void) {}
extern "C" fn no(_: *mut malloc_zone_t) -> c_int {
    0
}

static INTROSPECTION: Introspection = Introspection {
    enumerator,
    good_size,
    check,
    print,
    log,
    // the system's zone, still in the list, is locked around a fork by itself
    force_lock: nothing,
    force_unlock: nothing,
    statistics,
    zone_locked: no,
    enable_discharge_checking: no,
    disable_discharge_checking: nothing,
    discharge: log,
    enumerate_discharged_pointers: std::ptr::null(),
    reinit_lock: nothing,
    later: [std::ptr::null_mut(); 4],
};

/// The zones, the first of them the one `malloc` uses.
fn zones() -> Vec<*mut malloc_zone_t> {
    let (mut at, mut count) = (std::ptr::null_mut(), 0);
    // SAFETY: this process (`mach_task_self`), whose memory needs no reader; the list is copied out before anything
    // else can change it.
    #[allow(deprecated)] // libc points to a crate for this one function
    let found = unsafe {
        malloc_get_all_zones(
            libc::mach_task_self(),
            std::ptr::null(),
            &mut at,
            &mut count,
        )
    };
    if found != 0 || at.is_null() {
        return vec![];
    }
    // SAFETY: `count` pointers at `at`, by the call above.
    unsafe { std::slice::from_raw_parts(at, count as usize) }.to_vec()
}

/// Puts the stand-in first. Call it at the very start of `main`, before anything starts a thread, in a process that may
/// load CEF. It costs every allocation one more call until CEF is loaded, so a process that will not is left alone.
pub fn reserve() {
    if !system().is_null() {
        return;
    }
    // SAFETY: makes the purgeable zone, if it is not there, while the system's own is still first.
    let purgeable = unsafe { malloc_default_purgeable_zone() };
    let Some(&first) = zones().first() else {
        return;
    };
    SYSTEM.store(first, Ordering::Relaxed);
    // never freed: malloc keeps the pointer
    let ours: *mut Zone = Box::leak(Box::new(Zone {
        reserved: [std::ptr::null_mut(); 2],
        size,
        malloc,
        calloc,
        valloc,
        free,
        realloc,
        destroy: None,
        zone_name: NAME.as_ptr(),
        batch_malloc,
        batch_free,
        introspect: &INTROSPECTION,
        version: VERSION,
        memalign,
        free_definite_size,
        pressure_relief: relief,
        later: [std::ptr::null_mut(); 8],
    }));
    // A zone is added last, and the last one takes the place of one removed: ours, …, the system's, the purgeable.
    // SAFETY: `ours` lives for the rest of the process and has the fields its version says; the others are registered
    // zones. Nothing else runs yet that could free while the system's is out of the list.
    unsafe {
        malloc_zone_register(ours.cast());
        malloc_zone_unregister(first);
        malloc_zone_register(first);
        malloc_zone_unregister(purgeable);
        malloc_zone_register(purgeable);
    }
    if zones().first() != Some(&ours.cast()) {
        eprintln!("moga-gpu: no room kept for Chromium's allocator");
    }
}
