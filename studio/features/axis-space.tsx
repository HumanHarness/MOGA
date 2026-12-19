// Which axes the preview's 3D handles go along (#2000; core/axis-rings.ts): the space the element is seen in (world,
// the default: the same X, Y and Z for every element, as camera_rig and the transform rows read them), or the
// element's own as drawn (local: turned with it and the layers it follows, flipped where it is mirrored). A switch in
// the preview's tools menu, kept on this device as the pick labels are; a drag on now keeps the axes it was pressed
// with (formal/frame-gesture/AxisRotate.tla PressedSpace), the next press takes the new ones.
import { signal, Storage } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { AxisSpace } from '../../core/axis-rings.ts';
import { Segmented } from '../ui/tabs';

export const axisSpace = signal<AxisSpace>('world');
void Storage.getItem('moga.axisSpace').then((v) => (v === 'world' || v === 'local') && axisSpace.set(v));
export const setAxisSpace = (v: AxisSpace) => {
  axisSpace.set(v);
  void Storage.setItem('moga.axisSpace', v);
};

/** The switch, in the preview's tools menu (preview-tools.tsx). */
export function AxisSpaceSwitch() {
  return (
    <Segmented
      value={axisSpace()}
      items={[
        { value: 'world', label: tr('preview.axes_world') },
        { value: 'local', label: tr('preview.axes_local') },
      ]}
      onChange={setAxisSpace}
      testID="axis-space"
    />
  );
}
