import type { Model, Plan } from "../../schema/model";

export const SITE_URL = "https://modelpages.aeglelabs.dev";

const context = "https://schema.org";

export const websiteJsonLd = () => ({
  "@context": context,
  "@type": "WebSite",
  name: "ModelPages",
  url: `${SITE_URL}/`,
  description:
    "Chinese and open-weight AI models, each listed beside every subscription plan that serves it, with prices, limits and privacy terms as the vendor publishes them.",
  inLanguage: "en",
});

export const modelJsonLd = (model: Model) => ({
  "@context": context,
  "@type": "Product",
  name: model.name,
  brand: { "@type": "Brand", name: model.lab },
  url: `${SITE_URL}/models/${model.id}/`,
  category: model.kind,
});

export const planJsonLd = (plan: Plan) => ({
  "@context": context,
  "@type": "Product",
  name: plan.name,
  brand: { "@type": "Brand", name: plan.operator },
  url: `${SITE_URL}/plans/${plan.id}/`,
});

// A snippet in the JSON could close the script tag early; JSON allows the escape.
export const serializeJsonLd = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c");
