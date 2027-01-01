// MOGA's skills on the Marketplace: how to make a kind of film. A new project has none of them (only how MOGA's files are
// written comes with MOGA, skills/); an agent offers the one that fits and brings it in on a yes (issue #3261). Each is
// a source package (ops/source-packages.ts) of a SKILL.md and what it reads, with no component. A guide people read
// (docs/guides/<name>.md) is packed from that file, so there is one text; the rest are folders of market/.
//   node scripts/skill-packs.ts [name…] [--version 1.0.0] [--publish]      all of them when none is named
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { sourcePackage } from './official-package.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const GUIDES = path.join(REPO, 'docs/guides');
const FOLDERS = path.join(REPO, 'market');

/** description: when it fits, which both the Marketplace's search and the agent go by. licence: one the guide came
 * under, beside it in docs/guides/licenses/. */
type SkillPack = { title: string; description: string; tags: string[]; licence?: string };

export const SKILL_PACKS: Record<string, SkillPack> = {
  brief: {
    title: 'Write a brief',
    description:
      'For a new film that starts from a line or two: settle the one idea, the format, the exact words, the look and the sections with times before building.',
    tags: ['brief', 'script', 'storyboard'],
  },
  promo: {
    title: 'Make a promo',
    description:
      'For a promo, ad, launch film, app demo, event teaser, logo reveal or kinetic type: the hook, readable lines, the brand kept right, pace and ending.',
    tags: ['launch', 'product-demo', 'ad'],
  },
  explainer: {
    title: 'Make an explainer',
    description:
      'For a film that teaches: science, maths, a process, how a product works, data or history. One idea, correct figures, labels that stay long enough to read.',
    tags: ['explainer', 'education', 'data'],
  },
  characters: {
    title: 'Animate characters',
    description: 'For people, animals and mascots that walk, run, jump, reach, react or hold things: a rig of joints, gait and phases, acting.',
    tags: ['character', 'animation'],
  },
  styles: {
    title: 'Hold a style',
    description:
      'For a named look or medium: ink wash, watercolour, pixel art, paper cut-outs, vaporwave, woodcut and more, as rules of material, mark and colour.',
    tags: ['style', 'illustration'],
  },
  generative: {
    title: 'Particles, physics and shaders',
    description:
      'For motion that comes from rules rather than keyframes: particles, flocks, falling objects, flow fields and shaders that render the same every time.',
    tags: ['particles', 'shader', 'generative'],
  },
  'three-d': {
    title: 'Make a 3D shot',
    description: 'For an object, product, logo or set in 3D, a camera move, an exploded view or a data scene, with three.js.',
    tags: ['3d', 'camera'],
  },
  depth: {
    title: 'Move through depth',
    description: 'For cards that fly or turn in depth, a line carried across shots, and a camera that pushes or pulls.',
    tags: ['camera', '3d', 'transition'],
  },
  'smooth-shape-carried-transitions': {
    title: 'Carry every cut with one shape',
    description: 'For a film whose cuts are all carried by one shape that flies from shot to shot, as one continuous gesture.',
    tags: ['transition', 'shape'],
  },
  sound: {
    title: 'Plan the sound',
    description: 'For music, a beat, sound effects or a voice, and for films led by music: layers, cues on the picture and levels.',
    tags: ['music', 'sound', 'voice'],
  },
  'responsive-layout': {
    title: 'Lay out words that change',
    description: 'For components, cards, titles and captions whose words get longer: another language, new copy, a number that grows a digit.',
    tags: ['layout', 'title', 'captions'],
  },
  'filming-software': {
    title: 'Film software on a real screen',
    description: 'For a launch film or hero loop of an app or site that looks filmed through a lens: real pages on a real screen, camera moves and hard cuts.',
    tags: ['product-demo', 'launch', '3d'],
    licence: 'ibelick-skills.txt',
  },
  'photographing-software': {
    title: 'Photograph software',
    description: 'For a still of an app or site that looks photographed: a product photo, a hero image, a cover.',
    tags: ['product-demo', 'device-mockup'],
    licence: 'ibelick-skills.txt',
  },
  'device-frames': {
    title: 'Draw a device frame',
    description: 'Outlines, screen sizes, corners and cutouts of phones, tablets, watches, laptops and browsers, to draw one that is right.',
    tags: ['device-mockup', 'ui'],
    licence: 'ibelick-skills.txt',
  },
  'extract-taste': {
    title: 'Take the style of a reference',
    description:
      'When the person gives something to look like (a film, a site, an image, an app, a brand): measure its taste, then write it as tokens, TASTE.md rules and components.',
    tags: ['style', 'reference', 'brand'],
  },
  fork: {
    title: 'Remake a reference video',
    description: 'When the person wants the film in a reference video with their own product: keep its timing and motion, swap in their UI and assets.',
    tags: ['reference', 'product-demo', 'launch'],
  },
};

/** A guide as an agent reads it: the page with its front matter, its links to other guides as their skills. */
function guideSkill(name: string, pack: SkillPack): string {
  let linked = false;
  const page = fs.readFileSync(path.join(GUIDES, `${name}.md`), 'utf8');
  // the decision record says it for people who change MOGA; the manual every project has says it for an agent
  const text = page
    .replaceAll('(../decisions/html-pages.md)', '(skill:html-page)')
    .replace(/\[([^\]]+)\]\(([a-z-]+)\.md\)/g, (_, title: string, to: string) => {
      linked = true;
      return title === to ? `skill:${to}` : `${title} (skill:${to})`;
    });
  const more = linked ? '\n\nA skill named here that this project lacks is on the Marketplace as @moga/<its name>: offer it when this film needs it.' : '';
  return `---\nname: ${name}\nkind: guide\ndescription: ${JSON.stringify(pack.description)}\n---\n\n${text.trim()}${more}\n`;
}

/** Writes what a skill's package holds into an empty folder: SKILL.md, what it reads, and whose work it draws on. */
export function writeSkill(name: string, to: string): void {
  const pack = SKILL_PACKS[name];
  if (!pack) throw new Error(`unknown skill ${name}: ${Object.keys(SKILL_PACKS).join(', ')}`);
  const folder = path.join(FOLDERS, name);
  if (fs.existsSync(folder)) return fs.cpSync(folder, to, { recursive: true });
  fs.mkdirSync(to, { recursive: true });
  fs.writeFileSync(path.join(to, 'SKILL.md'), guideSkill(name, pack));
  fs.writeFileSync(path.join(to, 'CREDITS.md'), fs.readFileSync(path.join(GUIDES, 'CREDITS.md'), 'utf8').replace(/\[([^\]]+)\]\((?!https:)[^)]+\)/g, '$1'));
  if (pack.licence) fs.copyFileSync(path.join(GUIDES, 'licenses', pack.licence), path.join(to, 'LICENSE.txt'));
}

/** The package's name and what its card says. */
export const skillMeta = (name: string, version = '1.0.0') => {
  const { title, description, tags } = SKILL_PACKS[name]!;
  return { name: `@moga/${name}`, version, title, description, tags };
};

if (import.meta.filename === process.argv[1]) {
  const args = process.argv.slice(2);
  const publish = args.includes('--publish');
  const at = args.indexOf('--version');
  const version = at < 0 ? '1.0.0' : args[at + 1]!;
  const names = args.filter((a, i) => !a.startsWith('--') && (at < 0 || i !== at + 1));
  for (const name of names.length ? names : Object.keys(SKILL_PACKS)) {
    const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'moga-skill-')), name);
    try {
      writeSkill(name, dir);
      await sourcePackage({ dir: '', shared: '', folder: name, ...skillMeta(name) }, dir, version, publish, []);
    } finally {
      fs.rmSync(path.dirname(dir), { recursive: true, force: true });
    }
  }
}
