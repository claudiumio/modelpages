import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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

// The registry gate reads registry/specs.json beside the script, so a test that
// rewrites an entry needs its own copy of the tree; node_modules is linked, not copied.
describe("validate.mjs registry gate", () => {
  const registryRoot = mkdtempSync(join(tmpdir(), "modelpages-registry-"));
  for (const dir of ["scripts", "schema", "registry", "data"]) cpSync(join(root, dir), join(registryRoot, dir), { recursive: true });
  mkdirSync(join(registryRoot, "worker/refresh"), { recursive: true });
  cpSync(join(root, "worker/refresh/catalog-schema.generated.ts"), join(registryRoot, "worker/refresh/catalog-schema.generated.ts"));
  symlinkSync(join(root, "node_modules"), join(registryRoot, "node_modules"), "dir");

  const specs = JSON.parse(readFileSync(join(root, "registry/specs.json"), "utf8"));
  const entry = specs.models.find((m: { id: string }) => m.id === "alibaba/qwen3-30b-a3b");
  const subject = "alibaba/qwen3-30b-a3b";

  const runWithSpecs = (patch: (e: Record<string, unknown>) => void) => {
    const doc = structuredClone(specs);
    const target = doc.models.find((m: { id: string }) => m.id === subject);
    patch(target);
    writeFileSync(join(registryRoot, "registry/specs.json"), JSON.stringify(doc));
    const file = join(registryRoot, "catalog.json");
    writeFileSync(file, JSON.stringify(catalog));
    const result = spawnSync(process.execPath, [join(registryRoot, "scripts/validate.mjs"), file], {
      cwd: registryRoot,
      encoding: "utf8",
    });
    return { status: result.status, output: `${result.stdout}${result.stderr}` };
  };

  it("passes the committed registry", () => {
    expect(entry).toBeDefined();
    const result = runWithSpecs(() => {});
    expect(result.output).not.toContain(`registry/specs.json ${subject}:`);
    expect(result.status).toBe(0);
  });

  it("refuses a capability value that is not a boolean", () => {
    const result = runWithSpecs((e) => {
      e.capabilities = { reasoning: "yes" };
    });
    expect(result.status).toBe(1);
    expect(result.output).toContain(`registry/specs.json ${subject}: capabilities.reasoning must be a boolean`);
  });

  it("refuses a capability the catalog does not carry", () => {
    const result = runWithSpecs((e) => {
      e.capabilities = { thinking: true };
    });
    expect(result.status).toBe(1);
    expect(result.output).toContain("capabilities.thinking is not a flag the catalog carries");
  });

  it("refuses an entry with nothing to correct", () => {
    const result = runWithSpecs((e) => {
      delete e.limit;
      delete e.capabilities;
    });
    expect(result.status).toBe(1);
    expect(result.output).toContain("needs a window, modalities or a capability to correct");
  });

  it("refuses a modality the catalog does not carry", () => {
    const result = runWithSpecs((e) => {
      e.modalities = { input: ["text", "smell"], output: ["text"] };
    });
    expect(result.status).toBe(1);
    expect(result.output).toContain("modalities.input must list text|image|audio|video|pdf");
  });

  it("refuses modalities the catalog does not print", () => {
    const result = runWithSpecs((e) => {
      e.modalities = { input: ["text", "image", "video"], output: ["text"] };
    });
    expect(result.status).toBe(1);
    expect(result.output).toContain("the catalog prints modalities");
  });

  it("refuses a window the catalog does not print", () => {
    const result = runWithSpecs((e) => {
      e.limit = { ...(e.limit as Record<string, number>), context: 262_144 };
    });
    expect(result.status).toBe(1);
    expect(result.output).toContain(`registry/specs.json ${subject}: the catalog prints 131072 tokens`);
  });

  it("refuses an entry the catalog does not print", () => {
    const result = runWithSpecs((e) => {
      e.capabilities = { reasoning: false };
    });
    expect(result.status).toBe(1);
    expect(result.output).toContain("the catalog prints capabilities.reasoning true");
  });

  afterAll(() => rmSync(registryRoot, { recursive: true, force: true }));
});

afterAll(() => rmSync(sandbox, { recursive: true, force: true }));
