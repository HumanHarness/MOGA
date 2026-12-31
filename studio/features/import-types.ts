// The files import_file takes in, by extension, for the pickers that ask for some: what MOGA reads as media, and what a
// message, a code layer or the library uses.
const MEDIA = {
  video: 'mp4 mov webm m4v mkv mxf',
  image: 'png jpg jpeg gif webp svg avif',
  audio: 'mp3 wav m4a aac ogg flac',
  words: 'srt vtt ass ssa',
};
const REST = {
  colour: 'cube',
  documents: 'pdf docx txt md markdown',
  models: 'glb gltf vrm pmx pmd fbx obj usdz stl ply',
  fonts: 'ttf otf woff woff2',
  packages: 'json zip mogapkg',
};
const words = (o: Record<string, string>) => Object.values(o).join(' ').split(' ');
/** Every extension the file picker offers. */
export const IMPORTABLE = [...words(MEDIA), ...words(REST)];
/** A file of footage: a video, a picture, a sound or subtitles. */
export const FOOTAGE = new RegExp(`\\.(${words(MEDIA).join('|')})$`, 'i');
