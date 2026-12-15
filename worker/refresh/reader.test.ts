import puppeteer from "@cloudflare/puppeteer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { verifyPlanPage } from "./pages";
import { createCloudflareReader, fetchModelsDev, fetchText } from "./reader";

vi.mock("@cloudflare/puppeteer", () => ({ default: { launch: vi.fn() } }));

const page = (body: string, init: ResponseInit = {}) =>
  new Response(body, { headers: { "content-type": "text/html" }, ...init });

// A fetch that hangs until the caller aborts it, the way a request stuck behind a
// WAF behaves.
function hangingFetch(): { signal: () => AbortSignal | undefined; abort: () => void } {
  let signal: AbortSignal | undefined;
  let abort = () => {};
  vi.stubGlobal(
    "fetch",
    vi.fn((_url: string, init: RequestInit) => {
      signal = init.signal ?? undefined;
      return new Promise<Response>((_, reject) => {
        abort = () => reject(new DOMException("The operation was aborted due to timeout", "TimeoutError"));
      });
    }),
  );
  return { signal: () => signal, abort: () => abort() };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("vendor page fetch", () => {
  it("gives every fetch a deadline and reports a stuck page as a failed read", async () => {
    const hung = hangingFetch();
    const pending = fetchText("https://vendor.example/pricing");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(hung.signal()).toBeInstanceOf(AbortSignal);
    hung.abort();

    await expect(pending).rejects.toThrow(/timed out|timeout/i);

    const check = await verifyPlanPage(
      "acme-coding-plan",
      {
        plan_id: "acme-coding-plan",
        pricing_source: { url: "https://vendor.example/pricing", verified_at: "2026-12-15" },
        tiers: [
          {
            name: "Pro",
            price: [{ amount: 18, currency: "USD", period: "month", as_published: "$18/month" }],
            quotas: [],
            restrictions: [],
          },
        ],
      },
      {
        fetchText: (url: string) => {
          const pending = fetchText(url);
          setTimeout(hung.abort, 0);
          return pending;
        },
      },
      "2026-12-15",
    );
    expect(check.status).toBe("fetch_failed");
    expect(check.error).toContain("aborted due to timeout");
  });

  it("follows a redirect that stays on the vendor's own site", async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url.endsWith("/pricing")
        ? new Response(null, { status: 301, headers: { location: "https://www.vendor.example/plans" } })
        : page("<p>$18/month</p>"),
    );
    vi.stubGlobal("fetch", fetchMock);

    expect(await fetchText("https://www.vendor.example/pricing")).toContain("$18/month");
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "https://www.vendor.example/pricing",
      "https://www.vendor.example/plans",
    ]);
  });

  it("treats a shared multi-part suffix as two different sites", async () => {
    let hop = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        hop += 1;
        return hop === 1
          ? new Response(null, { status: 302, headers: { location: "https://evil.com.mx/plan" } })
          : page("<p>$18/month</p>");
      }),
    );

    await expect(fetchText("https://vendor.com.mx/precios")).rejects.toThrow(
      "redirect to evil.com.mx refused",
    );
  });

  it("treats two tenants of a shared platform as two sites", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () => new Response(null, { status: 302, headers: { location: "https://evil.pages.dev/" } }),
      ),
    );

    await expect(fetchText("https://vendor.pages.dev/precios")).rejects.toThrow(
      "redirect to evil.pages.dev refused",
    );
  });

  it("refuses a redirect to a host the catalog never chose", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () => new Response(null, { status: 302, headers: { location: "https://elsewhere.example/" } }),
      ),
    );

    await expect(fetchText("https://vendor.example/pricing")).rejects.toThrow(
      "redirect to elsewhere.example refused",
    );
  });

  it("stops following after two hops", async () => {
    const fetchMock = vi.fn(
      async () => new Response(null, { status: 307, headers: { location: "https://vendor.example/next" } }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchText("https://vendor.example/pricing")).rejects.toThrow("more than 2 redirects");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("refuses a body over the size cap, declared or not", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response("<p>small</p>", {
            headers: { "content-type": "text/html", "content-length": String(6 * 1024 * 1024) },
          }),
      ),
    );
    await expect(fetchText("https://vendor.example/pricing")).rejects.toThrow("over the 5242880 byte cap");

    const chunk = new Uint8Array(1024 * 1024);
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            new ReadableStream({
              start(controller) {
                for (let i = 0; i < 6; i += 1) controller.enqueue(chunk);
                controller.close();
              },
            }),
            { headers: { "content-type": "text/html" } },
          ),
      ),
    );
    await expect(fetchText("https://vendor.example/pricing")).rejects.toThrow("over the 5242880 byte cap");
  });
});

describe("models.dev fetch", () => {
  it("reads the dump and refuses an error answer", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response('{"a":{}}')),
    );
    expect(await fetchModelsDev()).toEqual({ body: '{"a":{}}', json: { a: {} } });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("down", { status: 503 })),
    );
    await expect(fetchModelsDev()).rejects.toThrow("models.dev HTTP 503");
  });
});

describe("render budget", () => {
  it("spends a render only when the page was read", async () => {
    vi.useFakeTimers();
    const launch = (puppeteer as unknown as { launch: ReturnType<typeof vi.fn> }).launch;
    launch
      .mockRejectedValueOnce(new Error("429 Browser time limit exceeded"))
      .mockImplementation(async () => ({
        newPage: async () => ({
          setExtraHTTPHeaders: async () => {},
          goto: async () => {},
          evaluate: async () => "ACME Pro $18/month",
        }),
        close: async () => {},
      }));

    const reader = createCloudflareReader({ DB: {} as D1Database, BROWSER: {} as Fetcher });
    await expect(reader.renderText?.("https://vendor.example/pricing")).rejects.toThrow("429");

    for (let i = 0; i < 12; i += 1) {
      const pending = reader.renderText?.("https://vendor.example/pricing");
      await vi.advanceTimersByTimeAsync(3_000);
      expect(await pending).toBe("ACME Pro $18/month");
    }
    await expect(reader.renderText?.("https://vendor.example/pricing")).rejects.toThrow(
      "browser render budget for this run is spent",
    );
    expect(launch).toHaveBeenCalledTimes(13);
    vi.useRealTimers();
  });
});
