// Reads vendor pages from the Worker: plain fetch first, then Browser Rendering
// for JS storefronts, then Firecrawl when it is configured. The order is the
// cost order; Firecrawl credits are the last resort, never the default.

import puppeteer from "@cloudflare/puppeteer";
import type { PageReader } from "./pages";
import { configuredSecret } from "./secrets";

const USER_AGENT = "ModelPages-refresh/1.0 (+https://modelpages.aeglelabs.dev)";

export interface RefreshEnv {
  DB: D1Database;
  BROWSER?: Fetcher;
  FIRECRAWL_API_KEY?: string;
}

export async function fetchText(url: string): Promise<string> {
  const response = await fetch(url, {
    headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml" },
    redirect: "follow",
    cf: { cacheTtl: 900 } as RequestInitCfProperties,
  });
  const body = await response.text();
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
    renderText: (url) => {
      renders += 1;
      if (renders > MAX_RENDERS_PER_RUN) throw new Error("browser render budget for this run is spent");
      return renderText(env.BROWSER, url);
    },
    ...(firecrawlKey ? { firecrawlText: (url: string) => firecrawlText(firecrawlKey, url) } : {}),
  };
}

export async function fetchModelsDev(): Promise<{ body: string; json: unknown }> {
  const response = await fetch("https://models.dev/api.json", {
    headers: { "user-agent": USER_AGENT },
    cf: { cacheTtl: 1800 } as RequestInitCfProperties,
  });
  if (!response.ok) throw new Error(`models.dev HTTP ${response.status}`);
  const body = await response.text();
  return { body, json: JSON.parse(body) };
}
