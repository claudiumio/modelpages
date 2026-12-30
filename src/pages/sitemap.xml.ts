import type { APIRoute } from "astro";
import { sitemapXml } from "../lib/discovery";
import { SECURITY_HEADERS } from "../lib/headers";
import { loadSnapshot } from "../lib/snapshot";

export const GET: APIRoute = async () => {
  const { catalog } = await loadSnapshot();
  const plans = catalog.plans.filter((plan) => plan.collection_status === "verified");
  return new Response(sitemapXml(catalog.models, plans), {
    headers: {
      "content-type": "application/xml; charset=utf-8",
      "cache-control": "public, max-age=60, s-maxage=300",
      ...SECURITY_HEADERS,
    },
  });
};

export const HEAD: APIRoute = GET;
