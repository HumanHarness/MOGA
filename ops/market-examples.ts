// These layers need timed input to show text. Only covers and Marketplace placements use it.
export const textExamples: Record<string, { at: number; props: string }> = {
  '@moga/kinetic-type/keyword-captions': {
    at: 0.5,
    props: 'place="center" units={["Make", "words", "move"]} info={["0,0,0,0", "0,0.3,0,1", "0,0.6,1,1"]} spans={["0,6"]}',
  },
  '@moga/kinetic-type/type-writer': {
    at: 0.35,
    props: 'text="trymoga.app" keys={["0","0.08","0.14","0.21","0.3","0.36","0.43","0.5","0.58","0.64","0.72"]}',
  },
};
