// Secrets the deploy creates as placeholders so the Worker boots without them.
// A secret holding the placeholder is not configured: the manual trigger stays
// closed and Firecrawl is never called with it.

export const NOT_CONFIGURED = "not-configured";

export function configuredSecret(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed && trimmed !== NOT_CONFIGURED ? trimmed : null;
}
