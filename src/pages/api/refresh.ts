import { env } from "cloudflare:workers";
import type { APIRoute } from "astro";
import { type RefreshOutcome, runRefresh } from "../../../worker/refresh";
import type { RefreshEnv } from "../../../worker/refresh/reader";

// Manual trigger for the same collection the cron runs. Needs the token from
// `wrangler secret put COLLECT_TOKEN`; without it the route does not exist.
export const POST: APIRoute = async ({ request }) => {
  const expected = (env as unknown as { COLLECT_TOKEN?: string }).COLLECT_TOKEN;
  if (!expected) return new Response("not configured", { status: 404 });
  if (request.headers.get("authorization") !== `Bearer ${expected}`) {
    return new Response("forbidden", { status: 403 });
  }

  const outcome: RefreshOutcome = await runRefresh(env as unknown as RefreshEnv);
  return new Response(JSON.stringify(outcome), {
    headers: { "content-type": "application/json; charset=utf-8" },
  });
};
