// Return only to Sprig pages. API endpoints, sign-in loops, cross-origin and
// protocol-relative targets are never valid account destinations.
export function returnPath(raw: string | null | undefined) {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\") || raw.length > 2048)
    return "/";
  try {
    const url = new URL(raw, "https://sprig.invalid");
    if (
      url.origin !== "https://sprig.invalid" ||
      !/^\/(?:calendar|onboarding|plants(?:\/[a-zA-Z0-9_-]+(?:\/edit)?)?|settings(?:\/[a-z-]+)?)?$/.test(
        url.pathname,
      )
    )
      return "/";
    url.searchParams.delete("_rsc");
    return url.pathname + url.search + url.hash;
  } catch {
    return "/";
  }
}
