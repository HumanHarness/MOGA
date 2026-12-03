// <claim-slam>: a launch claim hit out one phrase at a time ("Faster. Simpler. Yours."): each phrase fills the frame
// and slams in from in front of it, sharp, with a jolt of the camera, on its own beat; the ground flips between the
// primary colour and the surface on every hit, so each lands as a cut. The last phrase holds, then it leaves.
import { HIT, ARRIVE, LEAVE, baseCss, clamp, fitPx, h, leaveAt, mix, set, text, unitOf, type Ctx } from './launch.ts';

type Props = {
  text: string;
  beat: number;
  flip: boolean;
  start: number;
  hold: number;
  exit: boolean;
};

/** The phrases of a claim: split after . ! ? or at |, each keeping its own punctuation ("Faster. Simpler." → two). */
export function phrasesOf(claim: string): string[] {
  return String(claim ?? '')
    .split(/(?<=[.!?。！？])\s*|\s*\|\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
}

/** Which phrase shows at t (-1: none yet) and seconds since it hit. */
export function phraseAt(t: number, start: number, beat: number, n: number): { i: number; since: number } {
  if (n === 0 || t < start) return { i: -1, since: 0 };
  const i = Math.min(n - 1, Math.floor((t - start) / beat));
  return { i, since: t - start - i * beat };
}

export default class ClaimSlam extends HTMLElement {
  private p?: { ground: HTMLElement; stage: HTMLElement; word: HTMLElement };

  build() {
    const ground = h('div', 'ground abs');
    const word = h('div', 'word');
    const stage = h('div', 'stage', word);
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('claim-slam') +
          `
        claim-slam .ground { inset: 0; }
        claim-slam .stage { display: flex; align-items: center; justify-content: center; }
        claim-slam .word { font-weight: 800; letter-spacing: -0.035em; line-height: 1; white-space: nowrap; will-change: transform, filter; }
      `,
      ),
      ground,
      stage,
    );
    this.p = { ground, stage, word };
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (!this.p) this.build();
    const P = this.p!;
    const W = ctx.width || 1920;
    const u = unitOf(ctx);
    const phrases = phrasesOf(p.text);
    const beat = Math.max(0.25, p.beat || 0.6);
    const { i, since } = phraseAt(t, p.start, beat, phrases.length);
    const landed = p.start + beat * Math.max(0, phrases.length - 1) + HIT.dur;
    const out = leaveAt(ctx, landed, p.hold);
    const l = p.exit && t > out ? clamp(ctx.ease(LEAVE, t - out)) : 0;

    const phrase = i >= 0 ? phrases[i]! : '';
    text(P.word, phrase);
    // the largest size that fits, the same for every phrase so they read as one line said in beats
    const px = Math.min(...phrases.map((ph) => fitPx(ph, P.word, 300 * u, W * 0.84)), 300 * u);
    set(P.word, 'fontSize', `${px}px`);

    // the ground: surface, then primary on every other hit (flip), so each phrase lands as a cut
    const loud = p.flip && i >= 0 && i % 2 === 0;
    set(P.ground, 'background', loud ? 'var(--md-sys-color-primary)' : 'transparent');
    set(P.word, 'color', loud ? 'var(--md-sys-color-on-primary)' : 'var(--md-sys-color-on-surface)');
    set(P.ground, 'opacity', (1 - l).toFixed(3));

    // the hit: from far in front and soft to sharp, with a small give, and the camera jolts and settles
    const hit = clamp(ctx.ease(HIT, since));
    const give = since > HIT.dur * 0.6 ? 1 - 0.04 * (1 - clamp(ctx.ease(ARRIVE, since - HIT.dur * 0.6))) : 1;
    const jolt = since < 0.35 && i >= 0 ? Math.exp(-since * 14) * Math.sin(since * 70) * 10 * u : 0;
    // the last phrase holds with a slow push
    const drift = i === phrases.length - 1 ? clamp((t - landed) / Math.max(1, out - landed + 1)) : 0;
    const push = 1 + 0.03 * (0.5 - Math.cos(Math.PI * drift) / 2);
    set(
      P.word,
      'transform',
      `translate(${(jolt * 0.6).toFixed(2)}px, ${jolt.toFixed(2)}px) scale(${(mix(2.4, 1, hit) * give * push * (1 - l * 0.08)).toFixed(4)})`,
    );
    set(P.word, 'filter', hit < 0.999 ? `blur(${((1 - hit) * 16 * u).toFixed(2)}px)` : '');
    set(P.word, 'opacity', (i >= 0 ? clamp(since / 0.05) * (1 - l) : 0).toFixed(3));
  }
}
