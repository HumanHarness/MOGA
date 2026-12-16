// The preview's label-large tabular digits take about 10 px each. Keep two
// 8 px insets and leave room beside the value for its slider and diamond.
export const MAX_NUMBER_WIDTH = 104;
export function numberWidth(text: string) {
  let width = 16;
  for (const c of text) width += c === '.' ? 5 : 10;
  return Math.min(MAX_NUMBER_WIDTH, Math.max(64, width));
}
