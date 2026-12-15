// Re-reads the vendor page a curated record cites and proves the recorded
// strings are still on it. It never writes a price: a page that fails or no
// longer prints what the record cites is flagged and the record is kept.

import type { CuratedDoc } from "./catalog";

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  mdash: "—",
  ndash: "–",
  hellip: "…",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
};

export function decodeEntities(text: string): string {
  return String(text).replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, code: string) => {
    const key = code.toLowerCase();
    if (ENTITIES[key]) return ENTITIES[key];
    try {
      if (key.startsWith("#x")) return String.fromCodePoint(Number.parseInt(key.slice(2), 16));
      if (key.startsWith("#")) return String.fromCodePoint(Number(key.slice(1)));
    } catch {
      return match;
    }
    return match;
  });
}

export function htmlToText(html: string): string {
  return decodeEntities(
    String(html)
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1>/gi, " "),
  )
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** "$ 50 /Month(s)" and "$50/month(s)" are the same string to a reader. */
export const normalizeText = (text: string) =>
  String(text)
    .replace(/[\s\u00a0]+/g, "")
    .toLowerCase();

export function findMissing(text: string, literals: string[]): string[] {
  const hay = normalizeText(text);
  return literals.filter((literal) => !hay.includes(normalizeText(literal)));
}

export function priceLiterals(doc: CuratedDoc): string[] {
  const out: string[] = [];
  for (const tier of doc.tiers ?? []) {
    for (const price of tier.price ?? []) if (price.as_published) out.push(price.as_published);
  }
  return [...new Set(out)];
}

export function quotaLiterals(doc: CuratedDoc): string[] {
  const out: string[] = [];
  for (const tier of doc.tiers ?? []) {
    for (const quota of tier.quotas ?? []) {
      if (quota.limit_raw && /[0-9]/.test(quota.limit_raw)) out.push(quota.limit_raw);
    }
  }
  return [...new Set(out)];
}

export function observedAmounts(text: string): string[] {
  const seen = new Set<string>();
  for (const match of String(text).matchAll(/(?:us)?\$\s?(\d[\d,]*(?:\.\d+)?)/gi)) {
    const amount = match[1].replace(/,/g, "");
    if (Number(amount) > 0) seen.add(amount);
  }
  return [...seen].sort((a, b) => Number(a) - Number(b));
}

export type SourceStatus = "ok" | "literals_missing" | "fetch_failed" | "no_pricing_source";

export interface SourceCheck {
  plan: string;
  url: string;
  status: SourceStatus;
  method: "http" | "browser" | "firecrawl" | "none";
  literals: number;
  missing: string[];
  observed: string[];
  error?: string;
  checked_at: string;
}

export interface PageReader {
  fetchText(url: string): Promise<string>;
  renderText?(url: string): Promise<string>;
  firecrawlText?(url: string): Promise<string>;
}

export async function verifyPlanPage(
  planId: string,
  doc: CuratedDoc,
  reader: PageReader,
  today: string,
): Promise<SourceCheck> {
  const url = doc.pricing_source?.url;
  if (!url) {
    return {
      plan: planId,
      url: "",
      status: "no_pricing_source",
      method: "none",
      literals: 0,
      missing: [],
      observed: [],
      checked_at: today,
    };
  }

  const literals = priceLiterals(doc);
  const base = { plan: planId, url, literals: literals.length, checked_at: today };
  const seen: string[] = [];
  const failures: string[] = [];
  let missing = literals;
  let method: SourceCheck["method"] = "none";

  // A WAF block, a TLS error or a timeout is exactly when the browser helps, so a
  // failed fetch falls through to the next reader instead of ending the check.
  try {
    const body = await reader.fetchText(url);
    const text = htmlToText(body);
    seen.push(text);
    method = "http";
    missing = findMissing(text, literals);
  } catch (error) {
    failures.push(`fetch: ${messageOf(error)}`);
  }

  if (missing.length && reader.renderText) {
    try {
      const text = await reader.renderText(url);
      seen.push(text);
      method = "browser";
      missing = findMissing(text, literals);
    } catch (error) {
      failures.push(`browser: ${messageOf(error)}`);
    }
  }

  if (missing.length && reader.firecrawlText) {
    try {
      const text = await reader.firecrawlText(url);
      seen.push(text);
      method = "firecrawl";
      missing = findMissing(text, literals);
    } catch (error) {
      failures.push(`firecrawl: ${messageOf(error)}`);
    }
  }

  if (method === "none") {
    return {
      ...base,
      status: "fetch_failed",
      method,
      missing: literals,
      observed: [],
      error: failures.join("; "),
    };
  }

  return {
    ...base,
    status: missing.length ? "literals_missing" : "ok",
    method,
    missing,
    observed: observedAmounts(seen.join(" ")),
    ...(failures.length ? { error: failures.join("; ") } : {}),
  };
}

export async function verifySources(
  docs: CuratedDoc[],
  reader: PageReader,
  today: string,
): Promise<SourceCheck[]> {
  const checks: SourceCheck[] = [];
  for (const doc of docs) checks.push(await verifyPlanPage(doc.plan_id, doc, reader, today));
  return checks;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
