import type { QuotaWindow } from "../../schema/model";

// The vendor's string sometimes already carries the unit ("6,000 requests",
// "1,200 requests every 5 hours"); appending it again would print it twice.
const carriesUnit = (q: QuotaWindow) => q.unit === "unknown" || q.limit_raw.toLowerCase().includes(q.unit);

/** Allowance as a bare value: "20,000 credits", "6,000 requests". */
export const quotaValue = (q: QuotaWindow) => (carriesUnit(q) ? q.limit_raw : `${q.limit_raw} ${q.unit}`);

/** Allowance with its window: "month: 20,000 credits". */
export const quotaLine = (q: QuotaWindow) => `${q.window}: ${quotaValue(q)}`;
