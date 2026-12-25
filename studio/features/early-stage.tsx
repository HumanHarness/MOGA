// The preview's GPU device and renderer, got ready while a project is on its way (#2788): the preview itself is mounted
// once `moga serve` has started and the project is read, and would only then begin on both. The renderer waits in the
// engine's own code until the preview takes it (studio/ext/moga-native/src/stage/early.rs).
import { gpuView } from 'nsh';
import { projectId } from '../api';
import { info, launching } from '../store';
import { supportsNativePreview } from './preview-quality';

/** The window is on its way into a project (the app opened on one, or one was picked on the start screen) that is not
 * read yet. Never on the start screen itself, which may be all a person looks at. */
const coming = () => (launching() === false || !!projectId()) && !info();

const makeEarly = () => gpuView<{ coming: boolean }>('moga/stage-early', { props: ['coming'] });
let made: ReturnType<typeof makeEarly> | null = null;
const Early = (props: Parameters<ReturnType<typeof makeEarly>>[0]) => (made ??= makeEarly())(props);

export function EarlyStage() {
  // from the first project on, the view stays for the ones opened after it
  let came = false;
  const wanted = () => supportsNativePreview && (came ||= coming());
  return (
    <If when={wanted()}>
      <Early coming={coming()} class="absolute left-0 top-0 h-px w-px" style={{ pointerEvents: 'none' }} />
    </If>
  );
}
