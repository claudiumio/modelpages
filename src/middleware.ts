import { defineMiddleware } from "astro:middleware";
import { SECURITY_HEADERS } from "./lib/headers";
import { needsTrailingSlash } from "./lib/routes";

export const onRequest = defineMiddleware((context, next) => {
  const { pathname, search } = context.url;
  const method = context.request.method;
  if ((method !== "GET" && method !== "HEAD") || !needsTrailingSlash(pathname)) return next();
  return new Response(null, {
    status: 301,
    headers: {
      location: `${pathname}/${search}`,
      ...SECURITY_HEADERS,
    },
  });
});
