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
    const now = new Date(controller.scheduledTime);
    ctx.waitUntil(
      runRefresh(env as unknown as RefreshEnv, now)
        .then((outcome) => {
          console.log(
            `refresh ${outcome.status} at ${outcome.checked_at}${outcome.errors.length ? `: ${outcome.errors.join("; ")}` : ""}`,
          );
        })
        .catch(async (error) => {
          // An unhandled run must still leave an audit row, then fail the invocation
          // so the failure shows up in Workers observability.
          const message = error instanceof Error ? error.message : String(error);
          await recordRejectedRun((env as unknown as RefreshEnv).DB, {
            checked_at: now.toISOString().slice(0, 10),
            error: `refresh crashed: ${message}`,
            now,
          }).catch(() => {});
          console.error(`refresh crashed: ${message}`);
          throw error;
        }),
    );
  },
};
