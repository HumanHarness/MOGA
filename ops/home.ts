import os from 'node:os';
import path from 'node:path';

export const home = () => process.env.MOGA_HOME || path.join(os.homedir(), '.moga');
