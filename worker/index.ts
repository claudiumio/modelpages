// Worker entry: every request renders Astro from the current snapshot. The
// collection runs from the GitHub schedule through `POST /api/refresh`; the
// `scheduled` handler below is there for the day a cron trigger slot is free.

import { cf, finalize } from "@astrojs/cloudflare/fetch";
import { astro, FetchState } from "astro/fetch";
import { runRefreshAudited } from "./refresh";
import type { RefreshEnv } from "./refresh/reader";

// The workers.dev host exists because the schedule cannot get past the zone's Bot
// Fight Mode, so it is the collection's door and not a second copy of the site:
// only the API answers there, and everything else is a 404 that no crawler
// indexes. The custom domain keeps serving every page as before.
const isCollectionHost = (url: URL) => url.hostname.endsWith(".workers.dev");
const isApiPath = (pathname: string) => pathname.startsWith("/api/");

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (isCollectionHost(url) && !isApiPath(url.pathname)) {
      return new Response("not found", {
        status: 404,
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    }
    const state = new FetchState(request);
    const asset = await cf(state, env, ctx);
    if (asset) return asset;
    return finalize(state, await astro(state));
  },

  scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): void {
    const now = new Date(controller.scheduledTime);
    // The audited wrapper records a rejected row and rethrows, so a crashed run
    // fails the invocation and shows up in Workers observability.
    ctx.waitUntil(
      runRefreshAudited(env as unknown as RefreshEnv, now).then((outcome) => {
        console.log(
          `refresh ${outcome.status} at ${outcome.checked_at}${outcome.errors.length ? `: ${outcome.errors.join("; ")}` : ""}`,
        );
      }),
    );
  },
};
