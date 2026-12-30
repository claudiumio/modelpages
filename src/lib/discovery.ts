import { SITE_URL } from "./jsonld";

const escapeXml = (value: string) =>
  value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export interface DiscoveryModel {
  id: string;
  name: string;
  lab: string;
}

export interface DiscoveryPlan {
  id: string;
  name: string;
  operator: string;
}

const absolute = (path: string) => `${SITE_URL}${path}`;

export function sitemapXml(models: DiscoveryModel[], plans: DiscoveryPlan[]): string {
  const paths = [
    "/",
    "/about/",
    "/sources/",
    ...models.map((m) => `/models/${m.id}/`),
    ...plans.map((p) => `/plans/${p.id}/`),
  ];
  const urls = paths.map((path) => `  <url><loc>${escapeXml(absolute(path))}</loc></url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
}

export function robotsTxt(): string {
  return `User-agent: *\nAllow: /\n\nSitemap: ${absolute("/sitemap.xml")}\n`;
}

export function llmsTxt(models: DiscoveryModel[], plans: DiscoveryPlan[]): string {
  const lines = [
    "# ModelPages",
    "",
    "> Directory of Chinese and open-weight AI models, each listed beside every subscription plan that serves it, with prices, limits and privacy terms as the vendor publishes them.",
    "",
    "## Pages",
    "",
    `- [Home](${absolute("/")})`,
    `- [About](${absolute("/about/")})`,
    `- [Data and sources](${absolute("/sources/")})`,
    "",
    "## Subscriptions",
    "",
    ...plans.map((p) => `- [${p.name}](${absolute(`/plans/${p.id}/`)}): ${p.operator}`),
    "",
    "## Models",
    "",
    ...models.map((m) => `- [${m.name}](${absolute(`/models/${m.id}/`)}): ${m.lab}`),
    "",
  ];
  return lines.join("\n");
}
