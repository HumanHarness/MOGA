//! The performance cores that lowered work is kept to on Windows (#2396, #2553). Out of power throttling is not enough
//! below normal priority: Windows queues such work on the efficiency cores and leaves it there when other programs keep
//! them full, however idle the performance cores are. ops/power-throttling.ts keeps MOGA's own ffmpeg by the same rule.

/// A core as Windows describes it: the id a CPU set is chosen by, and its efficiency class, higher for a faster core.
#[derive(Clone, Copy)]
struct Core {
    id: u32,
    speed: u8,
}

/// The cores lowered work is kept to, or none where it may use them all: on a computer whose cores are alike, and where
/// the fast ones are fewer than half, as in a thin laptop, since the drawing thread needs those.
fn chosen(cores: &[Core]) -> Vec<u32> {
    let top = cores.iter().map(|c| c.speed).max().unwrap_or(0);
    let fast: Vec<u32> = cores
        .iter()
        .filter(|c| c.speed == top)
        .map(|c| c.id)
        .collect();
    if fast.len() < cores.len() && fast.len() * 2 >= cores.len() {
        fast
    } else {
        Vec::new()
    }
}

/// [`chosen`] of this computer's cores, read once. None where Windows does not say.
#[cfg(windows)]
pub fn fast() -> &'static [u32] {
    static FAST: std::sync::OnceLock<Vec<u32>> = std::sync::OnceLock::new();
    FAST.get_or_init(|| chosen(&all()))
}

#[cfg(windows)]
fn all() -> Vec<Core> {
    use windows::Win32::System::SystemInformation::{
        CpuSetInformation, GetSystemCpuSetInformation, SYSTEM_CPU_SET_INFORMATION,
    };
    let mut length = 0;
    // SAFETY: asks only for the length, with no buffer.
    let _ = unsafe { GetSystemCpuSetInformation(None, 0, &mut length, None, None) };
    // in words of 8 bytes, which the entries are aligned to
    let mut sets = vec![0u64; (length as usize).div_ceil(8)];
    let start = sets.as_mut_ptr();
    // SAFETY: the buffer is `length` bytes or more, and lives through the call.
    let told =
        unsafe { GetSystemCpuSetInformation(Some(start.cast()), length, &mut length, None, None) };
    let mut cores = Vec::new();
    if !told.as_bool() {
        return cores;
    }
    let mut at = 0;
    while at + size_of::<SYSTEM_CPU_SET_INFORMATION>() <= length as usize {
        // SAFETY: a whole entry lies at `at`, inside the buffer Windows filled in, aligned as Windows lays them out.
        let entry = unsafe { &*start.byte_add(at).cast::<SYSTEM_CPU_SET_INFORMATION>() };
        if entry.Size == 0 {
            break;
        }
        if entry.Type == CpuSetInformation {
            // SAFETY: the entry says it is a CPU set.
            let set = unsafe { entry.Anonymous.CpuSet };
            cores.push(Core {
                id: set.Id,
                speed: set.EfficiencyClass,
            });
        }
        at += entry.Size as usize; // a later Windows may make entries longer
    }
    cores
}

#[cfg(test)]
mod tests {
    use super::*;

    fn of(speeds: &[u8]) -> Vec<u32> {
        let cores: Vec<Core> = (256..)
            .zip(speeds)
            .map(|(id, &speed)| Core { id, speed })
            .collect();
        chosen(&cores)
    }

    #[test]
    fn only_a_computer_with_enough_fast_cores_keeps_lowered_work_to_them() {
        assert_eq!(of(&[1, 1, 1, 0, 0]), [256, 257, 258]);
        assert!(of(&[1, 1, 1]).is_empty(), "cores that are alike");
        assert!(
            of(&[1, 0, 0, 0]).is_empty(),
            "the drawing needs the fast one"
        );
        assert!(of(&[]).is_empty());
    }

    /// A lowered thread and a process started lowered are both kept to them.
    #[cfg(windows)]
    #[test]
    fn windows_keeps_lowered_work_to_the_fast_cores() {
        use std::os::windows::io::AsRawHandle;
        use windows::Win32::Foundation::HANDLE;
        use windows::Win32::System::Threading::{
            GetCurrentThread, GetProcessDefaultCpuSets, GetThreadSelectedCpuSets,
        };
        assert_eq!(
            all().len(),
            std::thread::available_parallelism().unwrap().get()
        );
        let sorted = |ids: &[u32], n: u32| {
            let mut ids = ids[..n as usize].to_vec();
            ids.sort();
            ids
        };
        let expected = sorted(fast(), fast().len() as u32);
        let thread = std::thread::spawn(move || {
            crate::lower();
            let (mut ids, mut n) = ([0; 1024], 0);
            // SAFETY: the calling thread's pseudo handle, and live locals.
            assert!(
                unsafe { GetThreadSelectedCpuSets(GetCurrentThread(), Some(&mut ids), &mut n) }
                    .as_bool()
            );
            sorted(&ids, n)
        });
        assert_eq!(thread.join().unwrap(), expected);
        let mut child =
            crate::spawn(std::process::Command::new("ping").args(["-n", "30", "127.0.0.1"]))
                .expect("a process starts");
        let (mut ids, mut n) = ([0; 1024], 0);
        // SAFETY: the child's handle, open while `child` lives, and live locals.
        let read = unsafe {
            GetProcessDefaultCpuSets(HANDLE(child.as_raw_handle()), Some(&mut ids), &mut n)
        };
        let _ = child.kill();
        let _ = child.wait();
        assert!(read.as_bool());
        assert_eq!(sorted(&ids, n), expected);
    }
}
