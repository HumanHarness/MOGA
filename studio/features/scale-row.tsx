// An element's scale in its tab as one row (docs/decisions/camera.md#scale-z): X, Y and, in depth, Z, each a
// percentage of its own size (core/scale-lock.ts), with a proportion lock as After Effects' chain. Locked, an edit
// writes `scale`; unlocked, that axis's stretch (`scaleX`, `scaleY`, `scaleZ`). The lock is the panel's state alone,
// per element: nothing is written for it, so locking and unlocking never touch a keyframe.
import { Text, untracked, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { attributeOffset } from '../../core/tool-bindings.ts';
import { percentOf, scaleEdit, SCALE_ATTRS, type Axis, type Scales } from '../../core/scale-lock.ts';
import type { TsxEl, TsxTree } from '../../core/tsx-tree.ts';
import { valueAt, valueOf, type Value } from '../../core/tsx-values.ts';
import { scoped } from '../scope';
import { playhead } from '../store';
import { IconButton } from '../ui/button';
import { PARAM_LOOK } from '../ui/param-look';
import { NumberField } from '../ui/scrub';
import { holdTsx, setTsx, tsxDraft } from './held-tsx';
import { PropertyRow } from './param-rows';
import { byName, focusParam, lookOf, params, shown, stopHere, toggleKey } from './params';
import { Branch } from './preview-branch';
import { numberAt } from './tsx-field';
import { tsxState } from './tsx-open';

/** Elements whose proportion lock is open (unlocked); every other element's is locked. */
const unlocked = scoped<ReadonlySet<string>>(new Set());

const numeric = (v: Value) => v.kind === 'number' || (v.kind === 'keys' && v.numeric);

/** Whether `sources` (an element's attributes as written) can be shown as one scale row: each of scale, scaleX, scaleY
 * and scaleZ it writes is a number or numeric keyframes, not worked out in the file. */
export const scaleRowFits = (sources: Record<string, string>) =>
  SCALE_ATTRS.some((a) => sources[a] !== undefined) && SCALE_ATTRS.every((a) => sources[a] === undefined || numeric(valueOf(sources[a]!)));

/** Whether a camera beside `el` sees it in depth: then it has a Z to show. */
function inDepth(tree: TsxTree | null | undefined, el: TsxEl): boolean {
  const among = (els: TsxEl[]): TsxEl[] | null => {
    if (els.includes(el)) return els;
    for (const e of els) {
      const found = among(e.children);
      if (found) return found;
    }
    return null;
  };
  return !!(tree && among(tree.root)?.some((e) => e.tag === 'Camera'));
}

export function ScaleRow(props: { last: boolean; node: TsxEl; sources: Record<string, string> }) {
  const id = `tsx-value-${props.node.id}-scale`;
  const tree = untracked(tsxState).tree;
  const offset = (attr: string) => (tree ? attributeOffset(tree, props.node.id, attr) : 0);
  const at = (attr: string) => ({ layer: '', node: props.node.id, attr });
  const written = (attr: string): Value => (props.sources[attr] === undefined ? { kind: 'number', n: 1 } : valueOf(props.sources[attr]!));
  /** attr's value at the playhead: as held, as the engine samples it, or as written */
  const now = (attr: string): number => {
    const draft = tsxDraft(at(attr)) as number | undefined;
    if (draft !== undefined) return draft;
    const x = byName().get(props.node.id + '/' + attr);
    const p = params();
    if (x && p) {
      const n = Number(shown(p, x));
      if (Number.isFinite(n)) return n;
    }
    const v = written(attr);
    return v.kind === 'number' ? v.n : v.kind === 'keys' ? valueAt(v.stops, Math.max(0, playhead() - offset(attr))) : 1;
  };
  const scales = (): Scales => ({
    scale: now('scale'),
    scaleX: now('scaleX'),
    scaleY: now('scaleY'),
    scaleZ: now('scaleZ'),
  });
  const locked = () => !unlocked().has(props.node.id);
  const axes = (): Axis[] => (props.sources.scaleZ !== undefined || inDepth(tsxState().tree, props.node) ? ['x', 'y', 'z'] : ['x', 'y']);
  // the value an edit writes, and how it is held: as it was when the edit began, so a drag does not chase its own writes
  const edit = (axis: Axis, percent: number, end: boolean, from: Scales) => {
    const e = scaleEdit(from, axis, percent, locked());
    if (!e) return;
    const held = numberAt(at(e.attr), written(e.attr), offset(e.attr));
    if (end) void setTsx(held, +e.value.toFixed(4));
    else holdTsx(held, e.value);
  };
  const scaleParam = () => byName().get(props.node.id + '/scale');
  return (
    <Branch last={props.last}>
      <View class="ml-(--space-8) py-(--space-1)">
        <PropertyRow
          p={params() ?? undefined}
          x={scaleParam()}
          label="scale"
          id={id}
          focusId={id + '-focus'}
          field="wide"
          focus={() => scaleParam() && focusParam(scaleParam()!.name)}
        >
          {/* one axis a line; beside them, the chain over the scale diamond */}
          <View class="flex-1 flex-row items-center gap-(--space-1)">
            <View class="flex-1 gap-(--space-1)">
              <Each of={axes()} key={(a: Axis) => a}>
                {(axis: () => Axis) => {
                  let from: Scales | null = null;
                  const begin = () => (from ??= untracked(scales));
                  return (
                    <View class="flex-row items-center gap-(--space-1)">
                      <Text class="text-(length:--type-label-medium) text-muted-foreground">{axis().toUpperCase()}</Text>
                      <NumberField
                        value={percentOf(scales(), axis())}
                        min={-1e6}
                        max={1e6}
                        step={0.1}
                        onChange={(n) => edit(axis(), n, false, begin())}
                        onEnd={(n) => {
                          edit(axis(), n, true, begin());
                          from = null;
                        }}
                        label={`scale ${axis().toUpperCase()} %`}
                        testID={`${id}-${axis()}`}
                      />
                    </View>
                  );
                }}
              </Each>
            </View>
            <View class="items-center gap-(--space-1)">
              <IconButton
                size="sm"
                icon={locked() ? 'link' : 'unlink'}
                selected={locked()}
                label={locked() ? tr('preview.scale_unlock') : tr('preview.scale_lock')}
                onPress={() =>
                  unlocked.update((s) => {
                    const next = new Set(s);
                    if (next.has(props.node.id)) next.delete(props.node.id);
                    else next.add(props.node.id);
                    return next;
                  })
                }
                testID={`${id}-lock`}
              />
              <If when={scaleParam()?.keyable ? scaleParam() : null}>
                {(x) => (
                  <IconButton
                    size="sm"
                    testID={id + '-key'}
                    icon={stopHere(params()!, x()) ? 'diamond-filled' : 'diamond-plus'}
                    label={stopHere(params()!, x()) ? tr('preview.params_key_remove') : tr('preview.params_key_add')}
                    tone={PARAM_LOOK[lookOf(params()!, x().name)].ink}
                    disabled={playhead() < (x().node?.offset ?? 0)}
                    onPress={() => void toggleKey(params()!, x())}
                  />
                )}
              </If>
            </View>
          </View>
        </PropertyRow>
      </View>
    </Branch>
  );
}
