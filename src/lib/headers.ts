// Every response the Worker answers — pages and API routes — carries these.
// Static assets get the four non-CSP ones from `public/_headers`, which the asset
// layer reads before the Worker is involved.
// The CSP keeps 'unsafe-inline' for scripts because the inline scripts are Astro's
// hydration bootstrap: its build-time hashes never reach an SSR response. A
// third-party script, an injected form target and an exfiltration endpoint all stay
// blocked.
// The one third-party origin allowed is Cloudflare's own Web Analytics beacon, which
// the edge injects into every HTML response under Bot Fight Mode.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  // Vite inlines the small woff2 subsets as data: URIs; without data: here that
  // subset fails to load and the browser logs a font-src violation.
  "font-src 'self' data:",
  "connect-src 'self' https://cloudflareinsights.com",
  "object-src 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
].join("; ");

export const SECURITY_HEADERS: Record<string, string> = {
  "content-security-policy": CSP,
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "x-frame-options": "DENY",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  "strict-transport-security": "max-age=31536000",
};
