import type { APIRoute } from "astro";
import { SECURITY_HEADERS } from "../../lib/headers";
import { loadSnapshot } from "../../lib/snapshot";

// What the collector last published, for a human or a monitor.
export const GET: APIRoute = async () => {
  const snapshot = await loadSnapshot();
  const meta = snapshot.meta;
  return new Response(
    JSON.stringify(
      {
        source: snapshot.source,
        error: snapshot.error ?? null,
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
        errors: meta?.errors ?? [],
        warnings: meta?.warnings ?? [],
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
