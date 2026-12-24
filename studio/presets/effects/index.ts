// Written by scripts/effect-previews.ts; do not edit. Each preset of core/effect-presets.ts drawn on one sample
// picture, its left half before and its right half after (the palette's effect cards, studio/features/palette-effects.ts).
import type { ImageAsset } from 'nsh';
import blurSoft from './blur-soft.webp';
import blur from './blur.webp';
import blurStrong from './blur-strong.webp';
import glowSoft from './glow-soft.webp';
import glow from './glow.webp';
import glowNeon from './glow-neon.webp';
import glowGold from './glow-gold.webp';
import glowPink from './glow-pink.webp';
import shadowLift from './shadow-lift.webp';
import shadow from './shadow.webp';
import shadowLong from './shadow-long.webp';
import shadowHard from './shadow-hard.webp';
import shadowGlow from './shadow-glow.webp';
import gradeMono from './grade-mono.webp';
import gradeFaded from './grade-faded.webp';
import gradeVivid from './grade-vivid.webp';
import gradePunch from './grade-punch.webp';
import gradeSoft from './grade-soft.webp';
import gradeWarm from './grade-warm.webp';
import gradeCool from './grade-cool.webp';
import gradeBright from './grade-bright.webp';
import gradeDark from './grade-dark.webp';
import gradeRetro from './grade-retro.webp';
import gradeFilm from './grade-film.webp';

export const EFFECT_PREVIEWS: Record<string, ImageAsset> = {
  'blur-soft': blurSoft,
  blur: blur,
  'blur-strong': blurStrong,
  'glow-soft': glowSoft,
  glow: glow,
  'glow-neon': glowNeon,
  'glow-gold': glowGold,
  'glow-pink': glowPink,
  'shadow-lift': shadowLift,
  shadow: shadow,
  'shadow-long': shadowLong,
  'shadow-hard': shadowHard,
  'shadow-glow': shadowGlow,
  'grade-mono': gradeMono,
  'grade-faded': gradeFaded,
  'grade-vivid': gradeVivid,
  'grade-punch': gradePunch,
  'grade-soft': gradeSoft,
  'grade-warm': gradeWarm,
  'grade-cool': gradeCool,
  'grade-bright': gradeBright,
  'grade-dark': gradeDark,
  'grade-retro': gradeRetro,
  'grade-film': gradeFilm,
};
