// Written by scripts/sound-previews.ts; do not edit. One sample (examples/sample/media/music.mp3, CC0) mixed by the
// engine as it is and with each voice changer and sound effect (the palette's sound effect cards).
import original from './original.m4a';
import voiceChipmunk from './voice-chipmunk.m4a';
import voiceGiant from './voice-giant.m4a';
import voiceRobot from './voice-robot.m4a';
import voiceTelephone from './voice-telephone.m4a';
import voiceMegaphone from './voice-megaphone.m4a';
import voiceHall from './voice-hall.m4a';
import effectReverb from './effect-Reverb.m4a';
import effectEcho from './effect-Echo.m4a';
import effectPitchShift from './effect-PitchShift.m4a';
import effectDistortion from './effect-Distortion.m4a';
import effectHighPass from './effect-HighPass.m4a';
import effectLowPass from './effect-LowPass.m4a';
import effectCompressor from './effect-Compressor.m4a';

/** Each sound's address (for `AudioPlayer`): `original`, then `voice-<id>` and `effect-<Tag>`. */
export const SOUND_PREVIEWS: Record<string, string> = {
  original: original,
  'voice-chipmunk': voiceChipmunk,
  'voice-giant': voiceGiant,
  'voice-robot': voiceRobot,
  'voice-telephone': voiceTelephone,
  'voice-megaphone': voiceMegaphone,
  'voice-hall': voiceHall,
  'effect-Reverb': effectReverb,
  'effect-Echo': effectEcho,
  'effect-PitchShift': effectPitchShift,
  'effect-Distortion': effectDistortion,
  'effect-HighPass': effectHighPass,
  'effect-LowPass': effectLowPass,
  'effect-Compressor': effectCompressor,
};
