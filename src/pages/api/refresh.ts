import { env } from "cloudflare:workers";
import type { APIRoute } from "astro";
import { type RefreshOutcome, revertToPrevious, runRefresh } from "../../../worker/refresh";
import type { RefreshEnv } from "../../../worker/refresh/reader";

// Manual trigger for the same collection the cron runs, and the rollback path.
// Needs the token from `cf workers secrets update COLLECT_TOKEN`; without it the
// route does not exist.
export const POST: APIRoute = async ({ request, url }) => {
  const expected = (env as unknown as { COLLECT_TOKEN?: string }).COLLECT_TOKEN;
  if (!expected) return new Response("not configured", { status: 404 });
  if (request.headers.get("authorization") !== `Bearer ${expected}`) {
    return new Response("forbidden", { status: 403 });
  }

  const payload: RefreshOutcome | Awaited<ReturnType<typeof revertToPrevious>> =
    url.searchParams.get("revert") === "1"
      ? await revertToPrevious(env as unknown as RefreshEnv)
      : await runRefresh(env as unknown as RefreshEnv);
  return new Response(JSON.stringify(payload), {
    headers: { "content-type": "application/json; charset=utf-8" },
  });
};
