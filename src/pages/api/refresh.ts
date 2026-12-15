import { env } from "cloudflare:workers";
import type { APIRoute } from "astro";
import { type RefreshOutcome, revertToPrevious, runRefreshAudited } from "../../../worker/refresh";
import type { RefreshEnv } from "../../../worker/refresh/reader";
import { configuredSecret } from "../../../worker/refresh/secrets";
import { SECURITY_HEADERS } from "../../lib/headers";

// Manual trigger for the same collection the GitHub schedule runs, and the
// rollback path. Needs the token from `cf workers secrets update COLLECT_TOKEN`;
// without it, with the deploy's `not-configured` placeholder, or with a token that
// does not match, the route does not exist: a 403 would announce it instead.
export const POST: APIRoute = async ({ request, url }) => {
  const expected = configuredSecret((env as unknown as { COLLECT_TOKEN?: string }).COLLECT_TOKEN);
  if (!expected || request.headers.get("authorization") !== `Bearer ${expected}`) {
    return new Response("not found", { status: 404 });
  }

  const headers = { "content-type": "application/json; charset=utf-8", ...SECURITY_HEADERS };
  let payload: RefreshOutcome | Awaited<ReturnType<typeof revertToPrevious>>;
  try {
    payload =
      url.searchParams.get("revert") === "1"
        ? await revertToPrevious(env as unknown as RefreshEnv)
        : await runRefreshAudited(env as unknown as RefreshEnv);
  } catch (error) {
    // The wrapper already stored the reason as a rejected row; answer 500 with it.
    const message = error instanceof Error ? error.message : String(error);
    return new Response(JSON.stringify({ status: "error", errors: [message] }), { status: 500, headers });
  }
  return new Response(JSON.stringify(payload), { headers });
};
