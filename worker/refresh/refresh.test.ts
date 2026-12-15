import { describe, expect, it } from "vitest";
import { runRefresh } from "./index";
import type { RefreshEnv } from "./reader";

// A database that cannot answer the read the completeness gate depends on.
class UnreadableDb {
  statements: Array<{ sql: string; values: unknown[] }> = [];

  prepare(sql: string) {
    const db = this;
    const statement = {
      bind(...values: unknown[]) {
        db.statements.push({ sql, values });
        return statement;
      },
      async first() {
        throw new Error("D1_ERROR: network unavailable");
      },
      async all() {
        throw new Error("D1_ERROR: network unavailable");
      },
      async run() {
        return { success: true };
      },
    };
    return statement;
  }
}

describe("runRefresh", () => {
  it("refuses to publish when the previous snapshot cannot be read", async () => {
    const db = new UnreadableDb();
    const outcome = await runRefresh(
      { DB: db as unknown as D1Database } as RefreshEnv,
      new Date("2026-12-15T06:00:00Z"),
    );

    expect(outcome.status).toBe("rejected");
    expect(outcome.errors[0]).toContain("snapshot read failed, completeness gate unavailable");
    expect(outcome.errors[0]).toContain("D1_ERROR: network unavailable");

    const rejected = db.statements.filter((entry) => entry.sql.includes("VALUES ('rejected'"));
    expect(rejected).toHaveLength(1);
    expect(rejected[0].values[3]).toContain("completeness gate unavailable");
    expect(db.statements.some((entry) => entry.sql.includes("'published'"))).toBe(false);
  });
});
