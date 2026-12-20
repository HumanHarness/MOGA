// The same bounded mirror acknowledgement as an operation. Jobs and streams retain
// their results when the tab cannot confirm a save.
export const backgroundSave: { confirm?: (result: unknown) => Promise<unknown> } = {};

export async function saveBackground(): Promise<boolean> {
  try {
    if (!backgroundSave.confirm) return false;
    await backgroundSave.confirm(undefined);
    return true;
  } catch {
    return false;
  }
}
