// What the rest of MOGA uses of the device's memory account: borrowing, waiting for it, and what is held.
export { NOW_RESERVE_GIB } from './memory.ts';
export { CLASSES, holdMemory, holdMemorySoon, memoryInUse, nextTry, poolState, unanswered, whenAnswered, type MemoryClass } from './memory-pool.ts';
