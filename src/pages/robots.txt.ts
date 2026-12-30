import type { APIRoute } from "astro";
import { robotsTxt } from "../lib/discovery";
import { SECURITY_HEADERS } from "../lib/headers";

export const GET: APIRoute = () =>
  new Response(robotsTxt(), {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=3600",
      ...SECURITY_HEADERS,
    },
  });

export const HEAD: APIRoute = GET;
