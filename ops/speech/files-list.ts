// The speech model's files (#1871), pinned by size and sha256: what ops/speech/files.ts fetches on the desktop and
// web/src/speech-files.ts in the tab. They are fetched from MOGA's own copy (download.trymoga.app, Cloudflare R2, the
// same bucket as the app's installers), byte for byte the upstream files named in `source`.

/** `url` is where MOGA fetches it, `source` where it was published. */
export type SpeechFile = { name: string; url: string; source: string; size: number; sha256: string };

const MOGA = 'https://download.trymoga.app/speech';

const SENSE_VOICE = 'https://huggingface.co/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17/resolve/2365baeacb507f821a0c8120fcee3d484dba7a07';
const SILERO = 'https://huggingface.co/onnx-community/silero-vad/resolve/e71cae966052b992a7eca6b17738916ce0eca4ec';

/** What a transcription needs: SenseVoice-Small (int8; FunAudioLLM's model under the FunASR model licence, which asks
 * that its source and name be kept with it), its tokens, and Silero VAD v5 (MIT). */
export const SPEECH_FILES = {
  model: {
    name: 'sensevoice-small-int8.onnx',
    url: `${MOGA}/sensevoice-small-int8.onnx`,
    source: `${SENSE_VOICE}/model.int8.onnx`,
    size: 239_233_841,
    sha256: 'c71f0ce00bec95b07744e116345e33d8cbbe08cef896382cf907bf4b51a2cd51',
  },
  tokens: {
    name: 'sensevoice-small-tokens.txt',
    url: `${MOGA}/sensevoice-small-tokens.txt`,
    source: `${SENSE_VOICE}/tokens.txt`,
    size: 315_894,
    sha256: 'f449eb28dc567533d7fa59be34e2abca8784f771850c78a47fb731a31429a1dc',
  },
  vad: {
    name: 'silero-vad-v5.onnx',
    url: `${MOGA}/silero-vad-v5.onnx`,
    source: `${SILERO}/onnx/model.onnx`,
    size: 2_243_022,
    sha256: 'a4a068cd6cf1ea8355b84327595838ca748ec29a25bc91fc82e6c299ccdc5808',
  },
} satisfies Record<string, SpeechFile>;

/** The model's name and version, as a transcript names what wrote it. */
export const SPEECH_MODEL = 'SenseVoice-Small (FunAudioLLM, int8, 2024-07-17)';

/** Bytes to fetch before the first transcription. */
export const SPEECH_BYTES = Object.values(SPEECH_FILES).reduce((n, f) => n + f.size, 0);

/** Where a file is fetched from: MOGA_SPEECH_MIRROR (a folder URL holding the files under their names) when it is set,
 * else its pinned address. */
export const speechUrl = (f: SpeechFile) => {
  const mirror = (typeof process === 'undefined' ? undefined : process.env.MOGA_SPEECH_MIRROR)?.replace(/\/+$/, '');
  return mirror ? `${mirror}/${f.name}` : f.url;
};
