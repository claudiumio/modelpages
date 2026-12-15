import { describe, expect, it, vi } from "vitest";

vi.mock("@astrojs/cloudflare/fetch", () => ({
  cf: async () => undefined,
  finalize: async (_state: unknown, response: Response) => response,
}));

vi.mock("astro/fetch", () => ({
  FetchState: class {
    request: Request;
    constructor(request: Request) {
      this.request = request;
    }
  },
  astro: async (state: { request: Request }) =>
    new Response(`astro ${new URL(state.request.url).pathname}`, { status: 200 }),
}));

const { default: worker } = await import("./index");

const call = (url: string) =>
  worker.fetch(new Request(url), {} as never, {} as never) as unknown as Promise<Response>;

describe("the workers.dev host", () => {
  it("serves no page there, only the API", async () => {
    const collections = await call("https://modelpages.claudioorjunior.workers.dev/");
    expect(collections.status).toBe(404);
    expect(await collections.text()).toBe("not found");

    expect(
      (await call("https://modelpages.claudioorjunior.workers.dev/models/zhipuai/glm-5.3/")).status,
    ).toBe(404);
    expect((await call("https://modelpages.claudioorjunior.workers.dev/sources/")).status).toBe(404);
  });

  it("keeps the API reachable for the schedule", async () => {
    const status = await call("https://modelpages.claudioorjunior.workers.dev/api/status.json");
    expect(status.status).toBe(200);

    const refresh = await call("https://modelpages.claudioorjunior.workers.dev/api/refresh");
    expect(refresh.status).toBe(200);
  });

  it("closes the site on any other hostname too", async () => {
    expect((await call("https://modelpages.pages.dev/")).status).toBe(404);
    expect((await call("https://modelpages.pages.dev/models/zhipuai/glm-5.3/")).status).toBe(404);
    expect((await call("https://modelpages.pages.dev/api/status.json")).status).toBe(200);
  });

  it("serves the site on the local dev server", async () => {
    expect((await call("http://localhost:4321/")).status).toBe(200);
    expect((await call("http://127.0.0.1:4321/models/zhipuai/glm-5.3/")).status).toBe(200);
  });

  it("leaves the site domain untouched", async () => {
    expect((await call("https://modelpages.aeglelabs.dev/")).status).toBe(200);
    expect((await call("https://modelpages.aeglelabs.dev/models/zhipuai/glm-5.3/")).status).toBe(200);
    expect((await call("https://modelpages.aeglelabs.dev/api/status.json")).status).toBe(200);
  });
});
