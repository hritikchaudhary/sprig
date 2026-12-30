// Register before the App Router. Waiting until the form mounts can let the
// router unmount it during this same popstate, before its guard gets a turn.
// Only forms with unsaved changes listen for the cancelable local event.
window.addEventListener("popstate", (event) => {
  if (!window.dispatchEvent(new Event("sprig:before-traversal", { cancelable: true }))) {
    event.stopImmediatePropagation();
  }
});
