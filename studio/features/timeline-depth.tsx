// A TSX layer's 3D switch and parent on its timeline row (docs/decisions/camera.md, points 5, 6 and 9; issue 1637):
// under a camera in its container a layer is in depth (seen by the camera as a plane, placed by z and turned by
// rotateX and rotateY) or flat (`fixed`, drawn on the frame in front of the lens), a cube pressed to switch it as After
// Effects' 3D layer switch; and the layer beside it it follows, picked from a menu as After Effects' parent column
// (set_parent, which keeps it where it is). Each a press, written at once.
import { t as tr } from 'nsh/i18n';
import { View } from 'nsh';
import type { TimelineRow } from '../../core/timeline-edit-rpc.ts';
import { isTsxPath } from '../../core/tsx-tree.ts';
import { op } from '../api';
import { here } from '../scope';
import { refresh, tell, timelineComposition } from '../store';
import { IconButton } from '../ui/button';
import { menuOpener, RightMenu, type MenuEntries } from '../ui/menu';
import { iconOfRow } from './timeline-looks';
import { rows } from './timeline-rows';

/** The layers beside a row (in the same container), which it may follow. */
export function besideOf(all: TimelineRow[], r: TimelineRow): TimelineRow[] {
  const up = (x: TimelineRow) => x.tsx?.path.split('/').slice(0, -1).join('/');
  return all.filter((x) => x !== r && x.tsx && up(x) === up(r) && x.tsx.tag !== 'Audio');
}

/** `hidden` while the row's labels are picked from in its place. */
export function DepthSwitches(props: { row: TimelineRow; hidden?: boolean }) {
  const r = props.row;
  const w = here();
  const opener = menuOpener();
  const write = (name: string, input: Record<string, unknown>) =>
    op(name, input, w).then(
      () => w.run(refresh),
      (e: unknown) => w.run(() => tell(String((e as Error)?.message ?? e))),
    );
  const composition = () => timelineComposition() ?? '';
  const flip = () => {
    const c = composition();
    // flat is `fixed`; in depth is the default, so the attribute goes
    void write('set_tsx_attr', {
      path: isTsxPath(c) ? c : `compositions/${c}.tsx`,
      element: r.id,
      attr: 'fixed',
      value: r.tsx?.depth === 'in' ? '{true}' : null,
    });
  };
  const follow = (parent: string | null, keep: boolean) => void write('set_parent', { composition: composition(), element: r.id, parent, keep });
  const choices = (keep: boolean): MenuEntries => [
    {
      label: tr('timeline.parent_none'),
      icon: 'unlink',
      disabled: !r.tsx?.parent,
      onSelect: () => follow(null, keep),
      testID: `timeline-parent-${keep ? '' : 'local-'}none-${r.id}`,
    },
    { type: 'separator' },
    ...besideOf(rows()?.rows ?? [], r).map((x) => {
      const id = x.tsx!.path.split('/').at(-1)!;
      return {
        label: x.label,
        icon: iconOfRow(x),
        disabled: id === r.tsx?.parent,
        onSelect: () => follow(id, keep),
        testID: `timeline-parent-${keep ? '' : 'local-'}${r.id}-${id}`,
      };
    }),
  ];
  const items = (): MenuEntries => [
    ...choices(true),
    { type: 'separator' },
    { label: tr('timeline.parent_local'), icon: 'link', submenu: choices(false), testID: `timeline-parent-local-${r.id}` },
  ];
  return (
    <If when={!props.hidden} else={<View class="h-8" />}>
      <View class="flex-row">
        {r.tsx?.depth ? (
          <IconButton
            icon="box"
            label={r.tsx.depth === 'in' ? tr('timeline.switch_flat') : tr('timeline.switch_depth')}
            size="sm"
            selected={r.tsx.depth === 'in'}
            onPress={flip}
            testID={`timeline-depth-${r.id}`}
          />
        ) : (
          <View class="h-8 w-8" />
        )}
        <RightMenu class="" items={items} opener={opener}>
          <IconButton
            icon="link"
            label={r.tsx?.parent ? tr('timeline.parent_of', { name: r.tsx.parent }) : tr('timeline.parent')}
            size="sm"
            selected={!!r.tsx?.parent}
            onPress={opener.hold}
            testID={`timeline-parent-${r.id}`}
          />
        </RightMenu>
      </View>
    </If>
  );
}
