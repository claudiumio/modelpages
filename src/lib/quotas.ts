import type { QuotaWindow } from "../../schema/model";

const CJK = /[\u3400-\u9fff]/;

// The vendor's own string sometimes already carries the unit ("6,000 次请求",
// "1,200 requests every 5 hours"); appending it again would print it twice.
const carriesUnit = (q: QuotaWindow) =>
  q.unit === "unknown" || CJK.test(q.limit_raw) || q.limit_raw.toLowerCase().includes(q.unit);

/** Allowance as a bare value: "20,000 credits", "6,000 次请求". */
export const quotaValue = (q: QuotaWindow) => (carriesUnit(q) ? q.limit_raw : `${q.limit_raw} ${q.unit}`);

/** Allowance with its window: "month: 20,000 credits". */
export const quotaLine = (q: QuotaWindow) => `${q.window}: ${quotaValue(q)}`;
