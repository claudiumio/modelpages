// Only counts and context windows are formatted here. Prices are strings
// published by the vendor and are rendered exactly as stored.
const nf = new Intl.NumberFormat("en-US");

export const fmtNum = (n: number) => nf.format(n);

export const fmtCount = (n: number, one: string, many = `${one}s`) =>
  `${nf.format(n)} ${n === 1 ? one : many}`;

export const fmtCtx = (n: number | null) => (n === null ? "media model" : `${nf.format(n)} ctx`);

const long = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const short = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

// models.dev sometimes publishes only the month ("2025-09"); keep that precision
// instead of inventing a day.
const monthLong = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const monthShort = new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });

const asDate = (iso: string) => new Date(`${iso.length === 7 ? `${iso}-01` : iso}T00:00:00Z`);
export const fmtDate = (iso: string) => (iso.length === 7 ? monthLong : long).format(asDate(iso));
export const fmtDateShort = (iso: string) => (iso.length === 7 ? monthShort : short).format(asDate(iso));

export const KIND_LABELS: Record<string, string> = {
  llm: "large language model",
  image_model: "image model",
  video_model: "video model",
  audio_model: "audio model",
};

export const labInitial = (lab: string) => lab.trim()[0]?.toUpperCase() ?? "#";
