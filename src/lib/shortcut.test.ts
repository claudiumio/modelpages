import { describe, expect, it } from "vitest";
import { shortcutLabel } from "./shortcut";

describe("search shortcut label", () => {
  it("names the command key on Apple platforms", () => {
    expect(shortcutLabel("MacIntel")).toBe("⌘ K");
    expect(shortcutLabel("iPhone")).toBe("⌘ K");
    expect(shortcutLabel("iPad")).toBe("⌘ K");
  });

  it("names the control key everywhere else", () => {
    expect(shortcutLabel("Win32")).toBe("Ctrl K");
    expect(shortcutLabel("Linux x86_64")).toBe("Ctrl K");
    expect(shortcutLabel("")).toBe("Ctrl K");
  });
});
