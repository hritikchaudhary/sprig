// One tab, one garden. No credentials, model settings, draft chats or images.
export const setupKey = "sprig-setup";
export function clearSetup() {
  try {
    sessionStorage.removeItem(setupKey);
  } catch {
    /* Storage may be unavailable. */
  }
}
