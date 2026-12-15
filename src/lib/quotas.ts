import type { QuotaWindow } from "../../schema/model";

/** The enum names the window; the page prints a sentence rather than the key. */
export const WINDOW_LABELS: Record<QuotaWindow["window"], string> = {
  "5h": "5h",
  day: "day",
  week: "week",
  month: "month",
  year: "year",
  billing_cycle: "billing cycle",
};

// The vendor's string sometimes already carries the unit ("6,000 requests",
// "1,200 requests every 5 hours"); appending it again would print it twice.
const carriesUnit = (q: QuotaWindow) => q.unit === "unknown" || q.limit_raw.toLowerCase().includes(q.unit);

/** Allowance as a bare value: "20,000 credits", "6,000 requests". */
export const quotaValue = (q: QuotaWindow) => (carriesUnit(q) ? q.limit_raw : `${q.limit_raw} ${q.unit}`);

/** Allowance with its window: "month: 20,000 credits". */
export const quotaLine = (q: QuotaWindow) => `${WINDOW_LABELS[q.window]}: ${quotaValue(q)}`;
