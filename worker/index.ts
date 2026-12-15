// Worker entry: every request renders Astro from the current snapshot. The
// collection runs from the GitHub schedule through `POST /api/refresh`; the
// `scheduled` handler below is there for the day a cron trigger slot is free.

import { cf, finalize } from "@astrojs/cloudflare/fetch";
import { astro, FetchState } from "astro/fetch";
import { runRefreshAudited } from "./refresh";
import type { RefreshEnv } from "./refresh/reader";

// The site answers on its own domain, and on the local dev server. Every other
// hostname — the workers.dev host the schedule calls, a future alias, a preview
// domain — resolves only under /api/, so no host can serve a second, indexable copy
// of the site. The workers.dev host exists because the schedule cannot get past the
// zone's Bot Fight Mode.
// Everything under /api/ is open on every hostname by design: a new route there is
// exposed from birth and needs its own guard (the token, or nothing sensitive).
const SITE_HOSTS = new Set(["modelpages.aeglelabs.dev", "localhost", "127.0.0.1", "[::1]"]);
const isApiPath = (pathname: string) => pathname.startsWith("/api/");
const servesOnlyApi = (url: URL) => !SITE_HOSTS.has(url.hostname) && !isApiPath(url.pathname);

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (servesOnlyApi(url)) {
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
