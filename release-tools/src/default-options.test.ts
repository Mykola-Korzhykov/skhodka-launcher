import { describe, expect, it } from "vitest";
import { buildDefaultOptionsText, supportsPackFormat } from "./default-options.js";

describe("default options", () => {
  it("detects supported pack formats for 1.21.1", () => {
    expect(supportsPackFormat({ pack: { pack_format: 34 } }, 34)).toBe(true);
    expect(supportsPackFormat({ pack: { min_format: 15, max_format: 999 } }, 34)).toBe(true);
    expect(supportsPackFormat({ pack: { supported_formats: [33, 34] } }, 34)).toBe(true);
    expect(supportsPackFormat({ pack: { pack_format: 46, supported_formats: [15, 44] } }, 34)).toBe(false);
  });

  it("builds resource pack lists", async () => {
    const text = await buildDefaultOptionsText([]);
    expect(text).toContain('resourcePacks:["vanilla","fabric"]');
    expect(text).toContain("incompatibleResourcePacks:[]");
    expect(text).toContain("lang:ru_ru");
    expect(text).toContain("guiScale:2");
  });
});
