// Worker entry: every request renders Astro from the current snapshot. The
// collection runs from the GitHub schedule through `POST /api/refresh`; the
// `scheduled` handler below is there for the day a cron trigger slot is free.

import { cf, finalize } from "@astrojs/cloudflare/fetch";
import { astro, FetchState } from "astro/fetch";
import { runRefreshAudited } from "./refresh";
import type { RefreshEnv } from "./refresh/reader";

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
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
