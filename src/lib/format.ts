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

export const fmtDate = (iso: string) => long.format(new Date(`${iso}T00:00:00Z`));
export const fmtDateShort = (iso: string) => short.format(new Date(`${iso}T00:00:00Z`));

export const KIND_LABELS: Record<string, string> = {
  llm: "large language model",
  image_model: "image model",
  video_model: "video model",
  audio_model: "audio model",
};

export const labInitial = (lab: string) => lab.trim()[0]?.toUpperCase() ?? "#";
