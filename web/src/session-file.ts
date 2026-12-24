// The file a sign-in to the Hub is kept in, which is one value: whose session it is, never merged (store.ts).

/** Whose session a sign-in's file holds, or null. */
export function sessionKey(text: string | undefined | null) {
  if (!text) return null;
  try {
    const { hub, token, user } = JSON.parse(text);
    return JSON.stringify([hub, token, user?.id]);
  } catch {
    return null;
  }
}
