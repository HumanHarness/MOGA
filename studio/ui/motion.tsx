// Motion: the M3 Expressive springs (md.sys.motion.spring.*, tokens/m3e.json), and a view that comes in on
// one. Spatial springs move things (a card rising into place, may overshoot a little); effects springs fade them (no
// overshoot). What appears on screen comes in on one of these rather than in a cut: a card, a snack bar, a list once its
// data arrives. Each one moves only its own view; switching a panel's tabs is a plain cut, and nothing animates the window.
import { createMotion, View, type JSX, type MotionSpring } from 'nsh';

/** A spring from its token: damping ratio and stiffness (mass 1). */
const spring = (dampingRatio: number, stiffness: number): MotionSpring => ({ stiffness, damping: 2 * dampingRatio * Math.sqrt(stiffness), mass: 1 });
export const SPRING = {
  /** md.sys.motion.spring.expressive.spatial.fast */
  spatialFast: spring(0.6, 800),
  /** md.sys.motion.spring.expressive.spatial.default */
  spatial: spring(0.8, 380),
  /** md.sys.motion.spring.expressive.spatial.slow */
  spatialSlow: spring(0.8, 200),
  /** md.sys.motion.spring.expressive.effects.default */
  effects: spring(1, 1600),
  /** md.sys.motion.spring.expressive.effects.fast */
  effectsFast: spring(1, 3800),
};

const FROM = {
  /** rises a little and fades in: content, a list */
  rise: { opacity: 0, translateY: 8 },
  /** grows a little and fades in: a card, a popup */
  grow: { opacity: 0, scale: 0.94 },
  /** fades in: what should not move */
  fade: { opacity: 0 },
};

/** A view that comes in on a spring when it is made (its first frame at `from`). Draw it again to play it again. */
export function Enter(props: { children?: JSX.Element; class?: string; from?: keyof typeof FROM; testID?: string }) {
  const from = FROM[props.from ?? 'rise'];
  const m = createMotion({
    initial: from,
    enter: {
      keyframes: Object.fromEntries(Object.entries(from).map(([k, v]) => [k, [v, k === 'opacity' || k === 'scale' ? 1 : 0]])),
      spring: props.from === 'fade' ? SPRING.effects : SPRING.spatial,
    },
  });
  return (
    <View class={props.class} style={m.style} testID={props.testID}>
      {props.children}
    </View>
  );
}
