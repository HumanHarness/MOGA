// A TSX layer's 3D switch and parent on its timeline row (docs/decisions/camera.md, points 5, 6 and 9; issue 1637):
// a layer in depth uses its active camera or the default lens. The cube switches threeD, keeping all keys. As After
// Effects' 3D layer switch; and the layer beside it it follows, picked from a menu as After Effects' parent column
// (set_parent, which keeps it where it is). Each a press, written at once.
import { t as tr } from 'nsh/i18n';
import { View } from 'nsh';
import type { TimelineRow } from '../../core/timeline-edit-rpc.ts';
import { isTsxPath } from '../../core/tsx-tree.ts';
import { editOrigin } from './tsx-open';
import { op } from '../api';
import { here } from '../scope';
import { playhead, refresh, tell, timelineComposition } from '../store';
import { IconButton, RowSwitch } from '../ui/button';
import { columnShown } from './timeline-columns';
import { menuOpener, RightMenu, type MenuEntries } from '../ui/menu';
import { iconOfRow } from './timeline-looks';
import { moveLayer } from './timeline-split';
import { pickTsx } from './tsx-picked';
import { revealMapping } from './tsx-nodes';
import { pickLayer, seek } from './feedback';
import { cameraCuts, rows } from './timeline-rows';
import { errorWords } from './error-words';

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
  const write = (name: string, input: Record<string, unknown>) => {
    if (name !== 'edit_elements') {
      const c = composition();
      const ifOrigin = editOrigin(isTsxPath(c) ? c : `compositions/${c}.tsx`, w);
      if (!ifOrigin) return;
      input = { ...input, ifOrigin };
    }
    return op(name, input, w).then(
      () => w.run(refresh),
      (e: unknown) => w.run(() => tell(errorWords(e))),
    );
  };
  const composition = () => timelineComposition() ?? '';
  const flip = () => {
    const c = composition();
    // Keep legacy fixed and the dormant transform intact. Undo restores the original source.
    void write('set_tsx_attr', {
      path: isTsxPath(c) ? c : `compositions/${c}.tsx`,
      element: r.id,
      attr: 'threeD',
      value: r.tsx?.depth === 'in' ? '{false}' : '{true}',
    });
  };
  const blur = r.tsx?.blur;
  const hasAngle = () => {
    if (blur?.own) return true;
    const data = rows();
    if (!data || r.tsx?.depth !== 'in') return false;
    const frame = Math.round(playhead() * data.fps);
    return data.rows.some(({ tsx }) => tsx?.blur?.own && !tsx.blur.off && tsx.filming?.some(([a, b]) => a <= frame && frame < b));
  };
  const blurOn = () => hasAngle() && !blur?.off;
  const toggleBlur = () =>
    void write('edit_elements', {
      composition: composition(),
      elements: [
        {
          element: r.id,
          props: { motionBlurOff: blurOn() || null, ...(!hasAngle() && !blur?.off ? { [r.tsx?.tag === 'Camera' ? 'shutter' : 'motionBlur']: 180 } : {}) },
        },
      ],
    });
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
        {!columnShown('depth') ? null : r.tsx?.depth ? (
          <RowSwitch
            icon="box"
            label={r.tsx.depth === 'in' ? tr('timeline.switch_flat') : tr('timeline.switch_depth')}
            on={r.tsx.depth === 'in'}
            onPress={flip}
            testID={`timeline-depth-${r.id}`}
          />
        ) : (
          <View class="h-8 w-8" />
        )}
        {!columnShown('blur') ? null : r.tsx?.tag !== 'Audio' && r.tsx?.tag !== 'Null' ? (
          <RowSwitch icon="motion-blur" label={tr('timeline.motion_blur')} on={blurOn()} onPress={toggleBlur} testID={`timeline-blur-${r.id}`} />
        ) : (
          <View class="h-8 w-8" />
        )}
        <If when={columnShown('parent')}>
          <RightMenu class="" items={items} opener={opener}>
            <RowSwitch
              icon="link"
              label={r.tsx?.parent ? tr('timeline.parent_of', { name: r.tsx.parent }) : tr('timeline.parent')}
              on={!!r.tsx?.parent}
              onPress={opener.hold}
              testID={`timeline-parent-${r.id}`}
            />
          </RightMenu>
        </If>
      </View>
    </If>
  );
}

export const cameraMenu = (r: TimelineRow, w = here()): MenuEntries =>
  r.tsx?.filming
    ? [
        {
          label: tr('rail.move_up'),
          icon: 'arrow-up',
          disabled: !!r.layer?.locked,
          shortcut: 'mod+]',
          onSelect: () => moveLayer('forward', r.id, w),
          testID: 'camera-up-' + r.id,
        },
        {
          label: tr('rail.move_down'),
          icon: 'arrow-down',
          disabled: !!r.layer?.locked,
          shortcut: 'mod+[',
          onSelect: () => moveLayer('backward', r.id, w),
          testID: 'camera-down-' + r.id,
        },
      ]
    : [];

export function pickClip(element: string, camera: boolean) {
  pickLayer('', element);
  if (camera) {
    pickTsx({ kind: 'layer', layer: element });
    revealMapping([element], 'lens');
  }
}
export function CutButtons() {
  const jump = (dir: number) => {
    const data = rows();
    if (!data) return;
    const frame = Math.round(playhead() * data.fps);
    const cuts = cameraCuts().filter((t) => dir * (Math.round(t * data.fps) - frame) > 0);
    if (cuts.length) seek(dir > 0 ? cuts[0]! : cuts.at(-1)!);
  };
  return (
    <View class="flex-row">
      <IconButton size="sm" icon="chevron-left" label={tr('timeline.prev_cut')} onPress={() => jump(-1)} testID="timeline-prev-cut" />
      <IconButton size="sm" icon="chevron-right" label={tr('timeline.next_cut')} onPress={() => jump(1)} testID="timeline-next-cut" />
    </View>
  );
}

export function CameraShade(props: { clip: TimelineRow['clips'][number]; filming?: [number, number][]; x: (t: number) => number }) {
  const c = props.clip;
  const dimmed = () => {
    const gaps: [number, number][] = [];
    if (!props.filming) return gaps;
    const fps = rows()?.fps ?? 30;
    let cursor = c.start;
    for (const [a, b] of props.filming) {
      if (cursor < a / fps) gaps.push([cursor, a / fps]);
      cursor = b / fps;
    }
    if (cursor < c.end) gaps.push([cursor, c.end]);
    return gaps;
  };
  return (
    <>
      {' '}
      {dimmed().map(([a, b]) => (
        <View
          class="absolute top-0 bottom-0 bg-background opacity-70"
          style={{ left: props.x(a) - props.x(c.start), width: props.x(b) - props.x(a), pointerEvents: 'none' }}
          testID={`timeline-covered-${c.element}-${a}`}
        />
      ))}
    </>
  );
}
