// One tab, one garden. No credentials, model settings, draft chats or images.
export const setupKey = "sprig-setup";
export function clearSetup() {
  try {
    sessionStorage.removeItem(setupKey);
  } catch {
    /* Storage may be unavailable. */
  }
}

// One sign-out can reach this document via the button, BroadcastChannel and
// storage. A second navigation would cancel the first and lose its warning.
let signingOut = false;
export function finishSignOut(deviceCleared = true) {
  if (signingOut) return;
  clearSetup();
  if (location.pathname === "/sign-in") return;
  signingOut = true;
  location.replace(deviceCleared ? "/sign-in" : "/sign-in?checkPush=1");
}
