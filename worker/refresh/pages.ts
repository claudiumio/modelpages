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

/**
 * "$29" sits inside "$290/month" and "$19" inside "$19.90", so a literal that
 * starts or ends with a digit only counts when no other digit — not even through a
 * decimal point or thousands separator — touches that edge. Whitespace is ignored
 * for the comparison, but a separator followed by whitespace ("$20, 3 seats",
 * "$20. 2025 pricing") is a separator between sentences, not a bigger number, so it
 * is marked before the whitespace is stripped.
 */
export function literalPresent(text: string, literal: string): boolean {
  const mark = (value: string) => normalizeText(value.replace(/([.,])\s+/g, "$1\u0000"));
  const hay = mark(String(text));
  // The recorded literal gets the same mark, otherwise a quote with ", " or ". "
  // could never match the page it came from.
  const needle = mark(literal);
  if (!needle) return false;
  const isDigit = (char: string | undefined) => char !== undefined && /[0-9]/.test(char);
  let index = hay.indexOf(needle);
  while (index !== -1) {
    const prev = hay[index - 1];
    const next = hay[index + needle.length];
    const beforeBlocks =
      isDigit(needle[0]) && (isDigit(prev) || ((prev === "." || prev === ",") && isDigit(hay[index - 2])));
    const afterBlocks =
      isDigit(needle[needle.length - 1]) &&
      (isDigit(next) || ((next === "." || next === ",") && isDigit(hay[index + needle.length + 1])));
    if (!beforeBlocks && !afterBlocks) return true;
    index = hay.indexOf(needle, index + 1);
  }
  return false;
}

export function findMissing(text: string, literals: string[]): string[] {
  return literals.filter((literal) => !literalPresent(text, literal));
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

export type SourceStatus = "ok" | "literals_missing" | "fetch_failed" | "no_pricing_source" | "not_checked";

export interface LiteralProbe {
  url: string;
  checked: number;
  status: "ok" | "partial" | "unreadable" | "fetch_failed" | "not_checked";
  missing: string[];
  error?: string;
}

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
  /** Quotas live on the docs page, not the storefront. Reported, never gating. */
  quotas?: LiteralProbe;
  /** The policy paragraph behind each privacy claim, read from its own source URL. */
  privacy?: LiteralProbe;
}

export interface PageReader {
  fetchText(url: string): Promise<string>;
  renderText?(url: string): Promise<string>;
  firecrawlText?(url: string): Promise<string>;
}

function claimLiterals(claim: { snippet?: string }): string[] {
  const out: string[] = [];
  for (const segment of (claim.snippet ?? "").split(/\.\.\.|…/)) {
    // Curated quotes keep the markdown emphasis of the page; the rendered page
    // prints the words, not the asterisks.
    const trimmed = segment
      .replace(/\*\*/g, "")
      .replace(/^[*_`]+|[*_`]+$/g, "")
      .trim();
    if (trimmed.length >= 40) out.push(trimmed);
  }
  return out;
}

export function privacyLiterals(doc: CuratedDoc): string[] {
  const out: string[] = [];
  for (const axis of ["trains_on_data", "zdr"] as const) {
    const claim = doc.privacy?.[axis];
    if (claim) out.push(...claimLiterals(claim));
  }
  // A per-model exception is a privacy claim too, and it is probed on its own page.
  for (const override of doc.privacy_overrides ?? []) {
    for (const axis of ["trains_on_data", "zdr"] as const) {
      const claim = override[axis];
      if (claim) out.push(...claimLiterals(claim));
    }
  }
  return [...new Set(out)];
}

/** Each claim cites its own policy page, so each page is read for its own quote. */
export function privacyClaims(doc: CuratedDoc): Array<{ url: string; literals: string[] }> {
  const byUrl = new Map<string, string[]>();
  const add = (claim: { status: string; source_url?: string } | undefined) => {
    if (!claim || claim.status === "not_declared" || !claim.source_url) return;
    const literals = claimLiterals(claim as Parameters<typeof claimLiterals>[0]);
    if (!literals.length) return;
    byUrl.set(claim.source_url, [...(byUrl.get(claim.source_url) ?? []), ...literals]);
  };
  for (const axis of ["trains_on_data", "zdr"] as const) add(doc.privacy?.[axis]);
  for (const override of doc.privacy_overrides ?? []) {
    add(override.trains_on_data);
    add(override.zdr);
  }
  return [...byUrl.entries()].map(([url, literals]) => ({ url, literals: [...new Set(literals)] }));
}

function mergeProbes(first: LiteralProbe, second: LiteralProbe): LiteralProbe {
  const rank: Record<LiteralProbe["status"], number> = {
    fetch_failed: 0,
    partial: 1,
    unreadable: 2,
    not_checked: 3,
    ok: 4,
  };
  const status = rank[first.status] <= rank[second.status] ? first.status : second.status;
  return {
    url: rank[second.status] < rank[first.status] ? second.url : first.url,
    checked: first.checked + second.checked,
    status,
    missing: [...first.missing, ...second.missing],
    ...(first.error || second.error ? { error: [first.error, second.error].filter(Boolean).join("; ") } : {}),
  };
}

async function probeLiterals(reader: PageReader, url: string, literals: string[]): Promise<LiteralProbe> {
  try {
    const body = await reader.fetchText(url);
    const missing = findMissing(htmlToText(body), literals);
    const status =
      missing.length === 0 ? "ok" : missing.length === literals.length ? "unreadable" : "partial";
    return { url, checked: literals.length, status, missing };
  } catch (error) {
    return {
      url,
      checked: literals.length,
      status: "fetch_failed",
      missing: literals,
      error: messageOf(error),
    };
  }
}

export async function verifyPlanPage(
  planId: string,
  doc: CuratedDoc,
  reader: PageReader,
  today: string,
  docsUrls: Record<string, string> = {},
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

  const quotaUrl = docsUrls[planId];
  const quotaLiteralsToCheck = quotaLiterals(doc);
  const quotas =
    quotaUrl && quotaLiteralsToCheck.length
      ? await probeLiterals(reader, quotaUrl, quotaLiteralsToCheck)
      : null;
  let privacy: LiteralProbe | undefined;
  for (const claim of privacyClaims(doc)) {
    const probe = await probeLiterals(reader, claim.url, claim.literals);
    if (!privacy) privacy = probe;
    else privacy = mergeProbes(privacy, probe);
  }

  if (!literals.length) {
    // A verified plan may publish tiers without prices; there is nothing to prove.
    return {
      ...base,
      status: "not_checked",
      method,
      missing: [],
      observed: observedAmounts(seen.join(" ")),
      ...(failures.length ? { error: failures.join("; ") } : {}),
      ...(quotas ? { quotas } : {}),
      ...(privacy ? { privacy } : {}),
    };
  }

  if (method === "none") {
    return {
      ...base,
      status: "fetch_failed",
      method,
      missing: literals,
      observed: [],
      error: failures.join("; "),
      ...(quotas ? { quotas } : {}),
      ...(privacy ? { privacy } : {}),
    };
  }

  return {
    ...base,
    status: missing.length ? "literals_missing" : "ok",
    method,
    missing,
    observed: observedAmounts(seen.join(" ")),
    ...(failures.length ? { error: failures.join("; ") } : {}),
    ...(quotas ? { quotas } : {}),
    ...(privacy ? { privacy } : {}),
  };
}

export async function verifySources(
  docs: CuratedDoc[],
  reader: PageReader,
  today: string,
  docsUrls: Record<string, string> = {},
): Promise<SourceCheck[]> {
  const checks: SourceCheck[] = [];
  for (const doc of docs) checks.push(await verifyPlanPage(doc.plan_id, doc, reader, today, docsUrls));
  return checks;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
