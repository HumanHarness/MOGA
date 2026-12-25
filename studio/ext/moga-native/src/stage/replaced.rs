// A clip or picture replaced under its name (#2885): only the frames that show it are drawn again, and no frame shows
// the file as it was.
use super::give_back::{FORMAT, Rig, account};
use super::*;

/// Each a picture of one pixel, by its colour.
const PICTURES: [([u8; 3], &[u8]); 4] = [
    (
        [255, 0, 0],
        b"\x00\x00\x00\x0c\x49\x44\x41\x54\x78\x9c\x63\xf8\xcf\xc0\x00\x00\x03\x01\x01\x00\xc9\xfe\x92\xef",
    ),
    (
        [0, 255, 0],
        b"\x00\x00\x00\x0c\x49\x44\x41\x54\x78\x9c\x63\x60\xf8\xcf\x00\x00\x02\x02\x01\x00\x7b\x09\x81\x78",
    ),
    (
        [0, 0, 255],
        b"\x00\x00\x00\x0c\x49\x44\x41\x54\x78\x9c\x63\x60\x60\xf8\x0f\x00\x01\x03\x01\x00\x08\x89\xc2\xec",
    ),
    (
        [255, 255, 255],
        b"\x00\x00\x00\x0c\x49\x44\x41\x54\x78\x9c\x63\xf8\xff\xff\x3f\x00\x05\xfe\x02\xfe\x0d\xef\x46\xb8",
    ),
];
const HEAD: &[u8] = b"\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x02\x00\x00\x00\x90\x77\x53\xde";
const TAIL: &[u8] = b"\x00\x00\x00\x00IEND\xae\x42\x60\x82";

/// A film of a second: picture `a` on the left for its first half, `b` on the right from 0.6 s on, and black behind.
struct Film {
    rig: Rig,
    replies: std::sync::mpsc::Sender<(u64, Fetched)>,
    _asked: Receiver<Ask>,
    dir: std::path::PathBuf,
    loads: u64,
    /// which of [`PICTURES`] `a` and `b` are now
    files: [usize; 2],
    /// how tall both are: what an edit changes
    tall: u32,
}

impl Film {
    fn new(name: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("moga-{name}-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("media")).unwrap();
        let mut rig = Rig::new(64, 1);
        // nothing filled: only the frames asked for are drawn
        rig.stage.heavy = Default::default();
        let ((asks, asked), (replies, answers)) = (channel(), channel());
        rig.stage.loader = Some(Loader { asks, answers });
        let mut film = Self {
            rig,
            replies,
            _asked: asked,
            dir,
            loads: 0,
            files: [0, 1],
            tall: 64,
        };
        film.replace([0, 1]);
        film
    }

    /// The files as the loader has them, and the film loaded as it does.
    fn replace(&mut self, files: [usize; 2]) {
        self.files = files;
        for (name, file) in ["a", "b"].iter().zip(files) {
            let bytes = [HEAD, PICTURES[file].1, TAIL].concat();
            std::fs::write(self.dir.join(format!("media/{name}.png")), bytes).unwrap();
        }
        self.load();
    }

    fn load(&mut self) {
        self.loads += 1;
        let (seq, tall) = (self.loads, self.tall);
        self.rig
            .stage
            .set_prop("load", Some(&json!(format!("{seq} film"))));
        let film = format!(
            r##"export default <Composition id="film" width={{64}} height={{64}} fps={{30}} duration={{1}} background="#000000">
              <Image id="a" src="media/a.png" fit="fill" x={{16}} y={{32}} w={{32}} h={{{tall}}} start={{0}} duration={{0.5}}/>
              <Image id="b" src="media/b.png" fit="fill" x={{48}} y={{32}} w={{32}} h={{{tall}}} start={{0.6}} duration={{0.4}}/>
            </Composition>;"##
        );
        let body = json!({ "entry": "film.tsx", "files": { "film.tsx": film }, "dir": self.dir });
        let (compiled, _) = compile(&body.to_string(), &mut Default::default()).unwrap();
        let named = files_named(&compiled.comp).unwrap();
        assert_eq!(named, ["media/a.png", "media/b.png"]);
        let media = named
            .into_iter()
            .zip(self.files.map(|f| f.to_string()))
            .collect();
        self.stamp("fonts");
        self.replies
            .send((seq, Fetched::Compiled(seq, Box::new(compiled), media)))
            .unwrap();
        self.rig.stage.take_loaded(&mut vec![]);
    }

    fn stamp(&mut self, rest: &str) {
        let told = Fetched::Stamp(rest.into(), HashMap::new());
        self.replies.send((self.loads, told)).unwrap();
        self.rig.stage.take_loaded(&mut vec![]);
    }

    /// Draws `frame` and checks that it shows the files as they are.
    fn shows(&mut self, frame: usize, what: &str) {
        let t = (frame as f64 + 0.5) / 30.;
        self.rig.stage.set_prop("t", Some(&json!(t)));
        let drawn = self.rig.drawn();
        // in the middle, where a picture is whatever its height
        let got = [16, 48].map(|x| self.pixel(&drawn, x, 32));
        let due = [(0..15, 0), (18..30, 1)].map(|(on, file)| match on.contains(&frame) {
            true => PICTURES[self.files[file]].0,
            false => [0; 3],
        });
        assert_eq!(got, due, "frame {frame} of {:?}, {what}", self.files);
    }

    fn pixel(&self, drawn: &wgpu::Texture, x: u32, y: u32) -> [u8; 3] {
        assert_eq!(FORMAT.block_copy_size(None), Some(4));
        let (device, queue) = (&self.rig.device, &self.rig.queue);
        let buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: None,
            size: 4,
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        let mut encoder = device.create_command_encoder(&Default::default());
        encoder.copy_texture_to_buffer(
            wgpu::TexelCopyTextureInfo {
                origin: wgpu::Origin3d { x, y, z: 0 },
                ..drawn.as_image_copy()
            },
            wgpu::TexelCopyBufferInfo {
                buffer: &buffer,
                layout: Default::default(),
            },
            wgpu::Extent3d {
                width: 1,
                height: 1,
                depth_or_array_layers: 1,
            },
        );
        queue.submit([encoder.finish()]);
        buffer.slice(..).map_async(wgpu::MapMode::Read, |_| {});
        device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
        let bytes = buffer.slice(..).get_mapped_range().unwrap();
        [bytes[0], bytes[1], bytes[2]]
    }

    /// How many frames were drawn, not found kept, since it was made.
    fn drawn(&self) -> u64 {
        let shelf = open(&self.rig.stage.shelf);
        shelf.frames.as_ref().map_or(0, |c| c.stats().misses)
    }
}

impl Drop for Film {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

#[test]
fn replacing_one_picture_keeps_the_frames_that_do_not_show_it() {
    let _account = account();
    let mut film = Film::new("replaced");
    let round = |film: &mut Film, what: &str| {
        let before = film.drawn();
        (0..30).for_each(|frame| film.shows(frame, what));
        film.drawn() - before
    };
    let first = round(&mut film, "first shown");
    assert!(first > 0);
    film.replace([0, 2]);
    // `b` is there for 12 of the 30, and a few either side are drawn again for safety
    let again = round(&mut film, "b replaced");
    assert!((1..20).contains(&again), "{again} frames drawn again");
    film.replace([0, 1]);
    assert_eq!(round(&mut film, "b put back"), 0);
    // a font may be in any frame
    film.stamp("other fonts");
    assert_eq!(round(&mut film, "a font added"), first);
}

/// Files replaced and put back, edits and undos, fonts told late, seeks and plays in random orders
/// (`formal/frame-disk/FileVersions.tla`).
#[test]
fn whatever_is_replaced_no_frame_shows_the_file_before() {
    let _account = account();
    for seed in 1..=8u64 {
        let mut x = seed.wrapping_mul(0x9e37_79b9_7f4a_7c15);
        let mut random = |n: usize| {
            x ^= x << 13;
            x ^= x >> 7;
            x ^= x << 17;
            (x % n as u64) as usize
        };
        let mut film = Film::new("replaced-monkey");
        for step in 0..120 {
            let op = random(8);
            match op {
                0 => {
                    let mut files = film.files;
                    files[random(2)] = random(4);
                    film.replace(files);
                }
                1 => {
                    film.tall = [64, 48, 32][random(3)];
                    film.load();
                }
                2 => film.stamp(["fonts", "other fonts"][random(2)]),
                3 => {
                    let playing = random(2) == 0;
                    film.rig.stage.set_prop("playing", Some(&json!(playing)));
                    film.rig.draw();
                    film.rig.stage.set_prop("playing", Some(&json!(false)));
                }
                _ => film.shows(random(30), &format!("seed {seed} step {step}")),
            }
        }
        assert!(film.drawn() > 0);
    }
}
