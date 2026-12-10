// The host's reference video: new metadata is awaited only by the load that asked for it.
export async function prepareReference(
  ref: string,
  src: string | undefined,
  signal: AbortSignal,
  filesIn: Promise<unknown>,
  files: ReadonlyMap<string, string>,
  ownUrl: (url: string) => boolean,
  mount: () => HTMLVideoElement,
) {
  // A blob URL seeks without decoding the whole data URL again.
  await filesIn;
  if (signal.aborted) return;
  const handed = files.get(ref.replace(/^\.?\//, ''));
  const blob = !handed && src ? await (await fetch(src, { signal })).blob() : null;
  if (signal.aborted) return;
  const url = handed ?? (blob ? URL.createObjectURL(blob) : '../reference?path=' + encodeURIComponent(ref));
  const v = mount();
  await new Promise<void>((ok, fail) => {
    const finish = () => {
      v.removeEventListener('loadedmetadata', finish);
      v.removeEventListener('error', failed);
      signal.removeEventListener('abort', finish);
      ok();
    };
    const failed = () => {
      fail(new Error('cannot play ' + ref));
      finish();
    };
    v.addEventListener('loadedmetadata', finish);
    v.addEventListener('error', failed);
    signal.addEventListener('abort', finish);
    if (ownUrl(v.src)) URL.revokeObjectURL(v.src);
    v.src = url;
  });
  return v;
}
