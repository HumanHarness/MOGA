// The font sheets every project draws with, in a tab (ops/brought-sheets.ts on a computer): the ones engine-draw.ts gives
// the engine, the stage page's as the site serves them and the packs' the build put in.
import { packSheets, stageCss } from './engine-draw.ts';

export const broughtSheets = async (): Promise<string[]> => [...(await stageCss()).map((s) => s.css), ...Object.values(packSheets)];
