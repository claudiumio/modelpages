import { describe, expect, it } from "vitest";
import type { Catalog, Model, Plan } from "../../schema/model";
import { buildCatalog, type CuratedDoc, type RawDump } from "./catalog";
import { verifyPlanPage, verifySources } from "./pages";
import { diffCatalogs, publishSnapshot, readCurrentSnapshot, recordRejectedRun, sha256Hex } from "./snapshot";
import { completenessErrors, validateCatalog } from "./validate";

const model = (id: string, extra: Partial<Model> = {}): Model => ({
  id,
  name: id,
  lab: "Zhipu AI",
  kind: "llm",
  weights: "open",
  limit: { context: 1000 },
  modalities: { input: ["text"], output: ["text"] },
  capabilities: { reasoning: true, tool_call: true, attachment: false },
  specs_source: { url: "https://models.dev/api.json", verified_at: "2026-12-15" },
  ...extra,
});

const catalog = (models: Model[], plans: Plan[] = []): Catalog => ({
  schema_version: 1,
  generated_at: "2026-12-15T00:00:00.000Z",
  sources: [{ name: "models.dev", url: "https://models.dev/api.json", fetched_at: "2026-12-15T00:00:00Z" }],
  models,
  plans,
});

const plan = (overrides: Partial<Plan> = {}): Plan => ({
  id: "acme-coding-plan",
  name: "ACME Coding Plan",
  operator: "ACME",
  plan_type: "coding_plan",
  market: "intl",
  audience: "individual",
  official_url: "https://acme.dev/plan",
  served_model_ids: ["zhipuai/glm-5.3"],
  compatible_clients: ["Cursor"],
  tiers: [
    {
      name: "Pro",
      price: [{ amount: 18, currency: "USD", period: "month", as_published: "$18/month" }],
      quotas: [{ window: "5h", limit_raw: "2,000 credits", unit: "credits" }],
      restrictions: [],
    },
  ],
  privacy: {
    policy_operator: "ACME",
    trains_on_data: {
      status: "not_declared",
      snippet: "",
      source_url: "https://acme.dev/privacy",
      verified_at: "2026-12-14",
    },
    zdr: {
      status: "not_declared",
      snippet: "",
      source_url: "https://acme.dev/privacy",
      verified_at: "2026-12-14",
    },
  },
  pricing_source: { url: "https://acme.dev/pricing", verified_at: "2026-12-14" },
  collection_status: "verified",
  plan_restrictions: [],
  ...overrides,
});

const curated: CuratedDoc = {
  plan_id: "acme-coding-plan",
  collection_status: "verified",
  pricing_source: { url: "https://acme.dev/pricing", verified_at: "2026-12-14" },
  tiers: [
    {
      name: "Pro",
      price: [{ amount: 18, currency: "USD", period: "month", as_published: "$18/month" }],
      quotas: [{ window: "5h", limit_raw: "2,000 credits", unit: "credits" }],
      restrictions: [],
    },
  ],
  privacy: plan().privacy,
  compatible_clients: ["Cursor"],
};

const dump = (extraModel = false): RawDump => ({
  zhipuai: {
    name: "Zhipu AI",
    models: {
      "glm-5.3": {
        id: "glm-5.3",
        name: "GLM-5.3",
        canonical_model_id: "zhipuai/glm-5.3",
        limit: { context: 1_000_000, output: 128_000 },
        modalities: { input: ["text"], output: ["text"] },
        open_weights: true,
        release_date: "2026-01-01",
      },
      ...(extraModel
        ? {
            "glm-9": {
              id: "glm-9",
              name: "GLM-9",
              canonical_model_id: "zhipuai/glm-9",
              limit: { context: 2_000_000 },
              modalities: { input: ["text"], output: ["text"] },
              open_weights: true,
              release_date: "2026-12-15",
            },
          }
        : {}),
    },
  },
  "acme-coding-plan": {
    name: "ACME Coding Plan",
    models: { pro: { id: "pro", name: "Pro", canonical_model_id: "zhipuai/glm-5.3" } },
  },
});

const registry = [
  {
    id: "acme-coding-plan",
    operator: "ACME",
    market: "intl" as const,
    plan_type: "coding_plan" as const,
    audience: "individual" as const,
    official_url: "https://acme.dev/plan",
  },
];

describe("catalog build", () => {
  it("joins the registry plan to the models the provider serves", () => {
    const built = buildCatalog({
      dump: dump(),
      registry,
      curated: [curated],
      today: "2026-12-15",
      dumpSha: "abc",
    });
    expect(built.catalog.models.map((m) => m.id)).toEqual(["zhipuai/glm-5.3"]);
    expect(built.catalog.plans[0].served_model_ids).toEqual(["zhipuai/glm-5.3"]);
    expect(built.catalog.plans[0].tiers[0].price[0].as_published).toBe("$18/month");
    expect(built.coverage.models_total).toBe(1);
    expect(built.coverage.plans_verified).toBe(1);
  });

  it("keeps a new model from the dump without any editorial step", () => {
    const built = buildCatalog({
      dump: dump(true),
      registry,
      curated: [curated],
      today: "2026-12-15",
      dumpSha: "abc",
    });
    expect(built.catalog.models.map((m) => m.id)).toContain("zhipuai/glm-9");
  });

  it("records a plan model that resolves to no catalog model instead of dropping it", () => {
    const built = buildCatalog({
      dump: {
        ...dump(),
        "acme-coding-plan": { name: "ACME", models: { ghost: { id: "ghost", name: "Ghost" } } },
      },
      registry,
      curated: [curated],
      today: "2026-12-15",
      dumpSha: "abc",
    });
    expect(built.joinReport.unresolved).toEqual([{ plan: "acme-coding-plan", served_as: "ghost" }]);
  });
});

describe("validation", () => {
  it("passes a catalog built from curated facts", () => {
    const built = buildCatalog({
      dump: dump(),
      registry,
      curated: [curated],
      today: "2026-12-15",
      dumpSha: "abc",
    });
    expect(validateCatalog(built.catalog).errors).toEqual([]);
  });

  it("refuses a price whose printed string does not carry the amount", () => {
    const broken = catalog(
      [model("zhipuai/glm-5.3")],
      [
        plan({
          tiers: [
            {
              name: "Pro",
              price: [{ amount: 18, currency: "USD", period: "month", as_published: "$80/month" }],
              quotas: [],
              restrictions: [],
            },
          ],
        }),
      ],
    );
    expect(validateCatalog(broken).errors.join("\n")).toContain("does not print the amount 18");
  });

  it("refuses a declared privacy claim without a verbatim snippet", () => {
    const broken = catalog(
      [model("zhipuai/glm-5.3")],
      [
        plan({
          privacy: {
            ...plan().privacy,
            trains_on_data: {
              status: "declared",
              value: "no",
              snippet: "",
              source_url: "https://acme.dev/privacy",
              verified_at: "2026-12-14",
            },
          },
        }),
      ],
    );
    expect(validateCatalog(broken).errors.join("\n")).toContain(
      "trains_on_data is declared without value and snippet",
    );
  });

  it("refuses a closed-weight model no plan serves", () => {
    const broken = catalog([model("zhipuai/glm-5.3", { weights: "closed" })]);
    expect(validateCatalog(broken).errors.join("\n")).toContain("closed-weight model listed without a plan");
  });

  it("blocks a truncated dump from replacing a fuller snapshot", () => {
    const previous = catalog([model("a/1"), model("a/2"), model("a/3"), model("a/4")], [plan()]);
    const next = catalog([model("a/1")], [plan()]);
    expect(completenessErrors(previous, next).length).toBeGreaterThan(0);
    expect(
      completenessErrors(previous, catalog([model("a/1"), model("a/2"), model("a/3")], [plan()])),
    ).toEqual([]);
  });
});

describe("vendor page check", () => {
  it("confirms the recorded prices are still printed", async () => {
    const result = await verifyPlanPage(
      "acme-coding-plan",
      curated,
      { fetchText: async () => "<p>Pro $18 / month</p>" },
      "2026-12-15",
    );
    expect(result).toMatchObject({ status: "ok", method: "http" });
    expect(result.observed).toEqual(["18"]);
  });

  it("flags a page that answers 404 and keeps the record", async () => {
    const result = await verifyPlanPage(
      "acme-coding-plan",
      curated,
      {
        fetchText: async () => {
          throw new Error("HTTP 404");
        },
      },
      "2026-12-15",
    );
    expect(result.status).toBe("fetch_failed");
    expect(curated.tiers?.[0].price[0].amount).toBe(18);
  });

  it("flags a page whose html changed and no longer prints the price", async () => {
    const result = await verifyPlanPage(
      "acme-coding-plan",
      curated,
      {
        fetchText: async () => "<p>Pricing moved to the app</p>",
        renderText: async () => "Pricing moved to the app",
      },
      "2026-12-15",
    );
    expect(result.status).toBe("literals_missing");
    expect(result.missing).toEqual(["$18/month"]);
  });

  it("reads the price from the rendered page when the served html is empty", async () => {
    const result = await verifyPlanPage(
      "acme-coding-plan",
      curated,
      { fetchText: async () => "<div>Loading…</div>", renderText: async () => "Pro $18/month" },
      "2026-12-15",
    );
    expect(result).toMatchObject({ status: "ok", method: "browser" });
  });

  it("checks every curated plan once", async () => {
    const checks = await verifySources(
      [curated, { plan_id: "no-source" }],
      { fetchText: async () => "$18/month" },
      "2026-12-15",
    );
    expect(checks.map((check) => check.status)).toEqual(["ok", "no_pricing_source"]);
  });
});

describe("diff", () => {
  it("names added, removed and changed models and join changes", () => {
    const before = catalog([model("a/b")], [plan({ served_model_ids: ["a/b"] })]);
    const after = catalog(
      [model("a/b", { limit: { context: 2 } }), model("a/c")],
      [plan({ served_model_ids: ["a/c"] })],
    );
    const diff = diffCatalogs(before, after);
    expect(diff.added).toEqual(["a/c"]);
    expect(diff.changed).toEqual([{ id: "a/b", fields: ["limit"] }]);
    expect(diff.joins).toEqual([{ plan: "acme-coding-plan", gained: ["a/c"], lost: ["a/b"] }]);
  });
});

interface FakeRow {
  id: number;
  status: "published" | "rejected";
  checksum: string;
  published_at: string;
  checked_at: string;
  error?: string;
  meta: string;
  payload: string;
}

class FakeD1 {
  rows: FakeRow[] = [];
  nextId = 1;

  prepare(sql: string) {
    const db = this;
    let values: unknown[] = [];
    const statement = {
      bind(...args: unknown[]) {
        values = args;
        return statement;
      },
      async first<T>(): Promise<T | null> {
        if (sql.includes("WHERE status = 'published'")) {
          const published = db.rows.filter((row) => row.status === "published").sort((a, b) => b.id - a.id);
          return (published[0] as unknown as T) ?? null;
        }
        if (sql.includes("RETURNING id")) {
          const id = db.nextId++;
          db.rows.push({
            id,
            status: "published",
            checksum: values[0] as string,
            published_at: values[1] as string,
            checked_at: values[2] as string,
            meta: values[3] as string,
            payload: values[4] as string,
          });
          return { id } as T;
        }
        return null;
      },
      async run() {
        if (sql.includes("'rejected'")) {
          db.rows.push({
            id: db.nextId++,
            status: "rejected",
            checksum: values[0] as string,
            published_at: values[1] as string,
            checked_at: values[2] as string,
            error: values[3] as string,
            meta: values[4] as string,
            payload: values[5] as string,
          });
        } else if (sql.startsWith("UPDATE snapshots")) {
          const row = db.rows.find((r) => r.id === Number(values[2]));
          if (row) {
            row.checked_at = values[0] as string;
            row.meta = values[1] as string;
          }
        }
        return { success: true };
      },
    };
    return statement;
  }
}

describe("snapshot publication", () => {
  const meta = {
    checked_at: "2026-12-15",
    sources: [],
    warnings: [],
    errors: [],
    coverage: {},
    join_report: { joined_by_slug: [], unresolved: [] },
    diff: { added: [], removed: [], changed: [], joins: [] },
  };

  it("publishes a valid catalog and keeps it when the next run is identical", async () => {
    const db = new FakeD1();
    const first = await publishSnapshot(db as unknown as D1Database, {
      catalog: catalog([model("a/b")]),
      meta,
      errors: [],
      now: new Date("2026-12-15T00:00:00Z"),
    });
    expect(first.status).toBe("published");

    const second = await publishSnapshot(db as unknown as D1Database, {
      catalog: catalog([model("a/b")]),
      meta,
      errors: [],
      now: new Date("2026-12-15T06:00:00Z"),
    });
    expect(second.status).toBe("unchanged");
    expect(db.rows.filter((row) => row.status === "published")).toHaveLength(1);

    const current = await readCurrentSnapshot(db as unknown as D1Database);
    expect(current?.checksum).toBe(await sha256Hex(JSON.stringify(catalog([model("a/b")]))));
  });

  it("records a rejected run and leaves the last valid snapshot live", async () => {
    const db = new FakeD1();
    await publishSnapshot(db as unknown as D1Database, {
      catalog: catalog([model("a/b")]),
      meta,
      errors: [],
      now: new Date("2026-12-15T00:00:00Z"),
    });
    const rejected = await publishSnapshot(db as unknown as D1Database, {
      catalog: catalog([]),
      meta,
      errors: ["completeness: models fell from 148 to 3; keeping the last snapshot"],
      now: new Date("2026-12-15T06:00:00Z"),
    });
    expect(rejected.status).toBe("rejected");
    const current = await readCurrentSnapshot(db as unknown as D1Database);
    expect(current?.payload.models).toHaveLength(1);
    expect(db.rows.filter((row) => row.status === "rejected")).toHaveLength(1);
  });

  it("records a run that never reached a catalog", async () => {
    const db = new FakeD1();
    await recordRejectedRun(db as unknown as D1Database, {
      checked_at: "2026-12-15",
      error: "models.dev HTTP 503",
      now: new Date(),
    });
    expect(db.rows[0]).toMatchObject({ status: "rejected", error: "models.dev HTTP 503" });
  });
});
