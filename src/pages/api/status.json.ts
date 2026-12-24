import type { APIRoute } from "astro";
import { SECURITY_HEADERS } from "../../lib/headers";
import { loadSnapshot, type SnapshotProblem } from "../../lib/snapshot";

// Exhaustive on purpose: a new SnapshotProblem fails to typecheck until it is
// listed here or deliberately kept out of the public body.
const PUBLIC_PROBLEMS: Record<SnapshotProblem, true> = {
  db_unavailable: true,
  snapshot_unreadable: true,
};

// Only a code leaves this route. The collector's own message can quote a D1 error
// or a vendor URL, so anything else is reported as a generic problem.
const publicProblem = (error?: string) =>
  error ? (Object.hasOwn(PUBLIC_PROBLEMS, error) ? (error as SnapshotProblem) : "unavailable") : null;

const ALLOWED_METHODS = "GET, HEAD, OPTIONS";

// What the collector last published, for a human or a monitor.
export const GET: APIRoute = async () => {
  const snapshot = await loadSnapshot();
  const meta = snapshot.meta;
  return new Response(
    JSON.stringify(
      {
        source: snapshot.source,
        error: publicProblem(snapshot.error),
        published_at: snapshot.publishedAt,
        checksum: snapshot.checksum,
        checked_at: meta?.checked_at ?? null,
        models: snapshot.catalog.models.length,
        plans: snapshot.catalog.plans.length,
        verified_plans: snapshot.catalog.plans.filter((plan) => plan.collection_status === "verified").length,
        pages:
          meta?.sources.map((source) => ({
            plan: source.plan,
            status: source.status,
            method: source.method,
            quotas: source.quotas?.status ?? null,
            privacy: source.privacy?.status ?? null,
          })) ?? [],
        // Counts, not text: a collector error can quote a D1 message or a
        // vendor URL, and this endpoint is public.
        errors: meta?.errors.length ?? 0,
        warnings: meta?.warnings.length ?? 0,
      },
      null,
      2,
    ),
    {
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "public, max-age=60",
        ...SECURITY_HEADERS,
      },
    },
  );
};

export const HEAD: APIRoute = GET;

export const ALL: APIRoute = ({ request }) => {
  if (request.method.toUpperCase() === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        allow: ALLOWED_METHODS,
        ...SECURITY_HEADERS,
      },
    });
  }
  return new Response(JSON.stringify({ error: "method_not_allowed" }), {
    status: 405,
    headers: {
      "content-type": "application/json; charset=utf-8",
      allow: ALLOWED_METHODS,
      "cache-control": "no-store",
      ...SECURITY_HEADERS,
    },
  });
};
