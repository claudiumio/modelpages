// Reads vendor pages from the Worker: plain fetch first, then Browser Rendering
// for JS storefronts, then Firecrawl when it is configured. The order is the
// cost order; Firecrawl credits are the last resort, never the default.

import puppeteer from "@cloudflare/puppeteer";
import type { PageReader } from "./pages";
import { configuredSecret } from "./secrets";

const USER_AGENT = "ModelPages-refresh/1.0 (+https://modelpages.aeglelabs.dev)";
const PAGE_TIMEOUT_MS = 15_000;
const MODELS_DEV_TIMEOUT_MS = 30_000;
const FIRECRAWL_TIMEOUT_MS = 30_000;
const MAX_PAGE_BYTES = 5 * 1024 * 1024;
const MAX_MODELS_DEV_BYTES = 50 * 1024 * 1024;
const MAX_REDIRECTS = 2;

// A curated host that redirects a little further along its own site is normal
// (a trailing slash, a docs path that moved); a redirect off the site would make
// the Worker read a host the catalog never chose, so it is refused.
// shortcut: multi-part suffixes ("com.cn") collapse to the top-level label, which
// is wrong for them; upgrade to the public suffix list if a vendor needs one.
const MULTI_PART = new Set([
  "com.cn",
  "net.cn",
  "org.cn",
  "com.br",
  "co.uk",
  "com.au",
  "com.hk",
  "com.tw",
  "co.jp",
  "com.sg",
]);
const siteOf = (host: string) => {
  const parts = host.split(".");
  return MULTI_PART.has(parts.slice(-2).join(".")) ? parts.slice(-3).join(".") : parts.slice(-2).join(".");
};

async function readCapped(response: Response, limitBytes: number): Promise<string> {
  const declared = Number(response.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > limitBytes) {
    throw new Error(`body of ${declared} bytes is over the ${limitBytes} byte cap`);
  }
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limitBytes) {
      await reader.cancel();
      throw new Error(`body is over the ${limitBytes} byte cap`);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

async function getCapped(
  url: string,
  options: { timeoutMs: number; limitBytes: number; headers: Record<string, string>; cacheTtl: number },
): Promise<{ response: Response; body: string }> {
  let target = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const response = await fetch(target, {
      headers: options.headers,
      redirect: "manual",
      signal: AbortSignal.timeout(options.timeoutMs),
      cf: { cacheTtl: options.cacheTtl } as RequestInitCfProperties,
    });
    if (response.status < 300 || response.status >= 400) {
      return { response, body: await readCapped(response, options.limitBytes) };
    }
    const location = response.headers.get("location");
    if (!location) return { response, body: await readCapped(response, options.limitBytes) };
    const next = new URL(location, target);
    if (siteOf(next.hostname) !== siteOf(new URL(target).hostname)) {
      throw new Error(`redirect to ${next.host} refused`);
    }
    target = next.toString();
  }
  throw new Error(`more than ${MAX_REDIRECTS} redirects`);
}

export interface RefreshEnv {
  DB: D1Database;
  BROWSER?: Fetcher;
  FIRECRAWL_API_KEY?: string;
}

export async function fetchText(url: string): Promise<string> {
  const { response, body } = await getCapped(url, {
    timeoutMs: PAGE_TIMEOUT_MS,
    limitBytes: MAX_PAGE_BYTES,
    headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml" },
    cacheTtl: 900,
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return body;
}

// Workers Free allows 10 browser minutes per day for the whole account. A run needs
// a render only for the pages whose HTML is a shell; twelve renders at ~8 s is about
// 6.5 minutes a day across four runs, leaving room for the rest of the account.
const MAX_RENDERS_PER_RUN = 12;

async function renderText(binding: Fetcher | undefined, url: string): Promise<string> {
  if (!binding) throw new Error("no Browser Rendering binding");
  const browser = await puppeteer.launch(binding);
  try {
    const page = await browser.newPage();
    // The kimi storefront serves its English prices only to an English locale.
    await page.setExtraHTTPHeaders({ "accept-language": "en-US,en;q=0.9" });
    await page.goto(url, { waitUntil: "networkidle2", timeout: 45_000 });
    await new Promise((resolve) => setTimeout(resolve, 3_000));
    return await page.evaluate(() => document.body?.innerText ?? "");
  } finally {
    await browser.close();
  }
}

async function firecrawlText(key: string, url: string): Promise<string> {
  const response = await fetch("https://api.firecrawl.dev/v2/scrape", {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ url, formats: ["markdown"], onlyMainContent: false, waitFor: 4_000 }),
    signal: AbortSignal.timeout(FIRECRAWL_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`firecrawl HTTP ${response.status}`);
  const payload = (await response.json()) as { data?: { markdown?: string }; markdown?: string };
  const text = payload.data?.markdown ?? payload.markdown;
  if (!text) throw new Error("firecrawl returned no markdown");
  return text;
}

export function createCloudflareReader(env: RefreshEnv): PageReader {
  let renders = 0;
  const firecrawlKey = configuredSecret(env.FIRECRAWL_API_KEY);
  return {
    fetchText,
    // The budget counts renders that happened, so a launch that fails does not
    // spend one of the twelve.
    renderText: async (url) => {
      if (renders >= MAX_RENDERS_PER_RUN) throw new Error("browser render budget for this run is spent");
      const text = await renderText(env.BROWSER, url);
      renders += 1;
      return text;
    },
    ...(firecrawlKey ? { firecrawlText: (url: string) => firecrawlText(firecrawlKey, url) } : {}),
  };
}

export async function fetchModelsDev(): Promise<{ body: string; json: unknown }> {
  const { response, body } = await getCapped("https://models.dev/api.json", {
    timeoutMs: MODELS_DEV_TIMEOUT_MS,
    limitBytes: MAX_MODELS_DEV_BYTES,
    headers: { "user-agent": USER_AGENT },
    cacheTtl: 1800,
  });
  if (!response.ok) throw new Error(`models.dev HTTP ${response.status}`);
  return { body, json: JSON.parse(body) };
}
