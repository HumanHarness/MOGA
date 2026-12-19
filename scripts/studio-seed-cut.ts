// `cut`, the seed's track composition (scripts/studio-seed.ts --tracks): two shots one after the other on track 1 and a
// title over the first on track 2, for the timeline's track drags (studio/test/timeline-move-track.test.tsx); on track 3
// a stretch of teaser, a clip that plays a source, for the slip (studio/test/timeline-slip.test.tsx).
export function cut(L: (zh: string, english: string) => string) {
  const shot = (id: string, start: number, end: number, fill: string) => ({
    id,
    type: 'shape',
    track: 'v1',
    start,
    end,
    props: { x: 960, y: 540, w: 1920, h: 1080, fill },
  });
  return {
    version: 2,
    timeline: 'tracks',
    meta: { title: L('剪辑', 'Cut'), width: 1920, height: 1080, fps: 30, duration: 6, background: '{md.sys.color.surface}' },
    tracks: [{ id: 'v1' }, { id: 'v2' }, { id: 'v3' }],
    elements: [
      shot('shot-a', 0, 3, '{md.sys.color.primary-container}'),
      shot('shot-b', 3, 6, '{md.sys.color.tertiary-container}'),
      {
        id: 'title',
        type: 'text',
        track: 'v2',
        start: 0.5,
        end: 2.5,
        props: { text: L('标题', 'Title'), x: 960, y: 540, fontSize: 140, color: '{md.sys.color.on-primary-container}' },
      },
      { id: 'nest', type: 'composition', track: 'v3', start: 3.5, end: 5.5, props: { composition: 'teaser', in: 1 } },
    ],
  };
}

// `street`, a track composition with a street shot on it, a video whose sound is turned off or split off onto a track
// under it (studio/test/timeline-clip-sound.test.tsx).
export function street(L: (zh: string, english: string) => string) {
  return {
    version: 2,
    timeline: 'tracks',
    meta: { title: L('街景', 'Street'), width: 1920, height: 1080, fps: 30, duration: 4, background: '{md.sys.color.surface}' },
    tracks: [{ id: 'v1' }],
    elements: [{ id: 'street', type: 'video', track: 'v1', start: 0, end: 3, props: { src: 'media:street', in: 0, x: 960, y: 540, w: 1920, h: 1080 } }],
  };
}

// `voice`, a track composition with a talking-head video that plays its own sound (a tone with two pauses) and music
// under it at a lower volume: both clips draw their waveform (studio/test/timeline-clip-wave.test.tsx).
export function voice(L: (zh: string, english: string) => string) {
  return {
    version: 2,
    timeline: 'tracks',
    meta: { title: L('配音', 'Voice'), width: 1920, height: 1080, fps: 30, duration: 6, background: '{md.sys.color.surface}' },
    tracks: [{ id: 'a1' }, { id: 'v1' }],
    elements: [
      { id: 'talk', type: 'video', track: 'v1', start: 0, end: 6, props: { src: 'media/talk.mp4', in: 0, x: 960, y: 540, w: 1920, h: 1080 } },
      { id: 'music', type: 'audio', track: 'a1', start: 0, end: 6, props: { src: 'media/music.mp3', in: 0, volume: 0.6 } },
    ],
  };
}

// `mix`, a track composition with one of each kind a clip shows under its name: a video's stills, an image's picture,
// a text's words, a shape and a sound (studio/test/timeline-clip-face.test.tsx). `media` holds the srcs the picture and
// the sound were imported as.
export function mix(L: (zh: string, english: string) => string, media: { coffee: string; music: string }) {
  const full = { x: 960, y: 540, w: 1920, h: 1080 };
  return {
    version: 2,
    timeline: 'tracks',
    meta: { title: L('混剪', 'Mix'), width: 1920, height: 1080, fps: 30, duration: 6, background: '{md.sys.color.surface}' },
    tracks: [{ id: 'v1' }, { id: 'v2' }, { id: 'v3' }, { id: 'v4' }, { id: 'v5' }],
    elements: [
      { id: 'music', type: 'audio', track: 'v1', start: 0, end: 6, props: { src: media.music } },
      { id: 'street', type: 'video', track: 'v2', start: 0, end: 4, props: { src: 'media:street', in: 0, ...full } },
      { id: 'coffee', type: 'image', track: 'v3', start: 1, end: 5, props: { src: media.coffee, ...full } },
      {
        id: 'title',
        type: 'text',
        track: 'v4',
        start: 0.5,
        end: 3.5,
        props: { text: L('夏日街头', 'Summer street'), x: 960, y: 540, fontSize: 140, color: '{md.sys.color.on-surface}' },
      },
      { id: 'band', type: 'shape', track: 'v5', start: 0.5, end: 3.5, props: { x: 960, y: 960, w: 1920, h: 160, fill: '{md.sys.color.primary}' } },
    ],
  };
}
