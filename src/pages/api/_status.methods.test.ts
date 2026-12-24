import { describe, expect, it, vi } from "vitest";
import { bundledCatalog } from "../../lib/catalog";
import type { SiteSnapshot } from "../../lib/snapshot";

const state: { snapshot: SiteSnapshot } = { snapshot: null as unknown as SiteSnapshot };
vi.mock("../../lib/snapshot", () => ({ loadSnapshot: async () => state.snapshot }));

const { HEAD, ALL } = await import("./status.json");

const request = (method: string) =>
  new Request("https://modelpages.aeglelabs.dev/api/status.json", { method });

describe("/api/status.json methods", () => {
  it("answers HEAD with the same status and headers as GET", async () => {
    state.snapshot = {
      catalog: bundledCatalog,
      meta: null,
      publishedAt: null,
      republishedAt: null,
      checksum: null,
      source: "bundled",
    };

    const response = await HEAD({} as never);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/json; charset=utf-8");
    expect(response.headers.get("strict-transport-security")).toBe("max-age=31536000");
  });

  it("answers OPTIONS with 204 and the allowed methods", async () => {
    const response = await ALL({ request: request("OPTIONS") } as never);

    expect(response.status).toBe(204);
    expect(response.headers.get("allow")).toBe("GET, HEAD, OPTIONS");
    expect(response.headers.get("strict-transport-security")).toBe("max-age=31536000");
    expect(await response.text()).toBe("");
  });

  it.each(["POST", "PUT", "PATCH", "DELETE"])("answers %s with 405 and an Allow header", async (method) => {
    const response = await ALL({ request: request(method) } as never);
    const body = await response.json();

    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET, HEAD, OPTIONS");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("strict-transport-security")).toBe("max-age=31536000");
    expect(body).toEqual({ error: "method_not_allowed" });
  });
});
