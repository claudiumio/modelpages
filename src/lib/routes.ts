const PAGE_PREFIXES = ["/models/", "/plans/"];
const PAGE_PATHS = new Set(["/about", "/sources"]);

/** Page URLs end in a slash; Astro's own trailing-slash redirect skips slugs with dots like /models/lab/glm-4.6. */
export function needsTrailingSlash(pathname: string): boolean {
  if (pathname === "/" || pathname.endsWith("/")) return false;
  return PAGE_PATHS.has(pathname) || PAGE_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}
