// The skills as the library lists them: what "/name" asks the agent to do, MOGA's own, the packages' and the project's.
import type { Skill } from '../../agent/skills.ts';

const FROM: Record<Skill['source'], string> = { project: '这个工程的', package: '来自素材包', moga: 'MOGA 自带' };

export const skillRows = (skills: Skill[], folderOf: (kind: string, name: string) => string) =>
  skills.map((k) => ({
    kind: 'skill' as const,
    name: k.name,
    title: '/' + k.name,
    detail: `技能 · ${FROM[k.source]}${k.description ? ' · ' + k.description : ''}`,
    folder: folderOf('skill', k.name),
    tags: [] as string[],
  }));
