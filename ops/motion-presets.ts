// The project's motion presets as an agent reads them: list_motion's answer, and what a pointed note brings of the
// presets its elements use.
import { MG, type Project } from './project.ts';

/** The project's motion presets (style + TASTE.md), each step with its spring measured: what list_motion answers. */
export function motionPresets(p: Project, role?: string) {
  const t = p.taste();
  const tokens = MG.flattenTokens(p.tokens());
  return Object.entries(t.motion)
    .filter(([, m]) => !role || m.role === role)
    .map(([name, m]) => ({
      name,
      role: m.role,
      description: m.description,
      steps: m.steps.map((st) => {
        const e = MG.easeSpec(st, tokens);
        const k = e && MG.curveStats(e);
        return {
          ...st,
          ...(e?.kind === 'spring'
            ? { stiffness: e.k, damping: e.z, feel: MG.springFeel(e.k, e.z) }
            : e?.kind === 'bezier'
              ? { bezier: e.p, dur: e.d }
              : e?.kind === 'curve'
                ? { curve: e.name, dur: e.d }
                : {}),
          ...(k ? { overshoot: k.overshoot, settle: k.settle, peak: k.peak } : { unresolved: true }),
        };
      }),
    }));
}
