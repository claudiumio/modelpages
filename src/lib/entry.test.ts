import { describe, expect, it, vi } from "vitest";
import { isoDate } from "./entry";

// What Firefox and Safari hand back for a day the calendar does not have: an
// Invalid Date, which toISOString() refuses to print.
class RejectingDate extends Date {
  constructor() {
    super(Number.NaN);
  }
}

describe("release dates", () => {
  it("keeps the two precisions the catalog publishes", () => {
    expect(isoDate("2026-12-14")).toBe("2026-12-14");
    expect(isoDate("2025-09")).toBe("2025-09");
    expect(isoDate("2024-02-29")).toBe("2024-02-29");
  });

  it("turns anything that is not a date into no date at all", () => {
    expect(isoDate(null)).toBeNull();
    expect(isoDate(undefined)).toBeNull();
    expect(isoDate("")).toBeNull();
    expect(isoDate("abc")).toBeNull();
    expect(isoDate("2026-1-1")).toBeNull();
    expect(isoDate("2026-13-99")).toBeNull();
    expect(isoDate("2026-00-10")).toBeNull();
    expect(isoDate("2026-12-32")).toBeNull();
    expect(isoDate("2026-02-31")).toBeNull();
    expect(isoDate("2026-02-29")).toBeNull();
    expect(isoDate("2026-12-14T00:00:00Z")).toBeNull();
  });

  it("returns no date instead of throwing when the engine rejects the day", () => {
    vi.stubGlobal("Date", RejectingDate);
    try {
      expect(isoDate("2026-12-14")).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
