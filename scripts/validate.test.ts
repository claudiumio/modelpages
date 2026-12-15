import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

// The gate has to bite on a lifecycle the registry would not back, or a retired
// date still in the future; a catalog that passes is the other half of the check.
const root = resolve(__dirname, "..");
const sandbox = mkdtempSync(join(tmpdir(), "modelpages-gate-"));
const catalog = JSON.parse(readFileSync(join(root, "data/catalog.json"), "utf8"));

const run = (doc: unknown) => {
  const file = join(sandbox, `catalog-${Math.random().toString(36).slice(2)}.json`);
  writeFileSync(file, JSON.stringify(doc));
  const result = spawnSync(process.execPath, [join(root, "scripts/validate.mjs"), file], {
    cwd: root,
    encoding: "utf8",
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
};

const withModel = (id: string, patch: (m: Record<string, unknown>) => void) => {
  const doc = structuredClone(catalog);
  const model = doc.models.find((m: { id: string }) => m.id === id);
  if (!model) throw new Error(`model ${id} is missing from the catalog`);
  patch(model);
  return doc;
};

describe("validate.mjs lifecycle gate", () => {
  it("passes the committed catalog", () => {
    const result = run(catalog);
    expect(result.output).not.toMatch(/error model .*lifecycle/);
    expect(result.status).toBe(0);
  });

  it("refuses a notice with no snippet", () => {
    const result = run(
      withModel("alibaba/qwen3.5-plus", (m) => {
        (m.lifecycle as { source: { snippet: string } }).source.snippet = "";
      }),
    );
    expect(result.status).toBe(1);
    expect(result.output).toContain("lifecycle needs the lab's notice in the snippet");
  });

  it("refuses an end date before the model was released", () => {
    const result = run(
      withModel("alibaba/qwen3.5-plus", (m) => {
        (m.lifecycle as { ends_on: string }).ends_on = "2025-01-19";
      }),
    );
    expect(result.status).toBe(1);
    expect(result.output).toContain("is before the release date");
  });

  it("refuses a retired model whose end date is still ahead", () => {
    const result = run(
      withModel("alibaba/qwen3.5-plus", (m) => {
        (m.lifecycle as { status: string }).status = "retired";
      }),
    );
    expect(result.status).toBe(1);
    expect(result.output).toContain("still ahead; that is deprecated");
  });

  it("refuses a lifecycle the registry does not carry", () => {
    const result = run(
      withModel("zhipuai/glm-5.3", (m) => {
        m.lifecycle = {
          status: "deprecated",
          ends_on: "2027-01-19",
          source: {
            url: "https://example.com/notice",
            snippet: "A notice nobody could check against the registry.",
            verified_at: "2026-12-15",
          },
        };
      }),
    );
    expect(result.status).toBe(1);
    expect(result.output).toContain("carries a lifecycle that registry/lifecycle.json does not back");
  });

  it("refuses an https notice that is not either status", () => {
    const result = run(
      withModel("zhipuai/glm-5.3", (m) => {
        m.lifecycle = {
          status: "gone-ish",
          source: {
            url: "https://example.com/notice",
            snippet: "A notice nobody could check against the registry.",
            verified_at: "2026-12-15",
          },
        };
      }),
    );
    expect(result.status).toBe(1);
    expect(result.output).toContain("lifecycle status must be deprecated|retired");
  });

  it("refuses a reading that does not say it is one", () => {
    const result = run(
      withModel("alibaba/qwen3-32b", (m) => {
        const source = (m.lifecycle as { source: { origin: string; note?: string } }).source;
        source.origin = "inferred";
        delete source.note;
      }),
    );
    expect(result.status).toBe(1);
    expect(result.output).toContain("origin inferred needs the note that explains the reading");
  });

  it("refuses an origin the contract does not define", () => {
    const result = run(
      withModel("alibaba/qwen3-32b", (m) => {
        (m.lifecycle as { source: { origin: string } }).source.origin = "hearsay";
      }),
    );
    expect(result.status).toBe(1);
    expect(result.output).toContain("lifecycle origin must be vendor_notice|inferred");
  });
});

afterAll(() => rmSync(sandbox, { recursive: true, force: true }));
