// Worker entry: every request renders Astro from the current snapshot, and the
// cron trigger runs the collection that publishes a new one.

import { cf, finalize } from "@astrojs/cloudflare/fetch";
import { astro, FetchState } from "astro/fetch";
import { runRefresh } from "./refresh";
import type { RefreshEnv } from "./refresh/reader";
import { recordRejectedRun } from "./refresh/snapshot";

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const state = new FetchState(request);
    const asset = await cf(state, env, ctx);
    if (asset) return asset;
    return finalize(state, await astro(state));
  },

  scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): void {
    ctx.waitUntil(
      runRefresh(env as unknown as RefreshEnv, new Date(controller.scheduledTime)).then((outcome) => {
        console.log(
          `refresh ${outcome.status} at ${outcome.checked_at}${outcome.errors.length ? `: ${outcome.errors.join("; ")}` : ""}`,
        );
      }),
    );
  },
};
