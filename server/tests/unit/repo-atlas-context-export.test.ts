import { describe, expect, it, vi } from "vitest";

describe("RepoAtlas context export path allowlist", () => {
  it("allows Kotlin script sources while keeping unsupported files blocked", async () => {
    vi.stubEnv("DATABASE_URL", "postgresql://localhost:5432/collabspace_test");
    const { isRepoAtlasContextPathAllowed } = await import("../../src/services/repo-atlas.service.js");
    expect(isRepoAtlasContextPathAllowed("src/main.kts")).toBe(true);
    expect(isRepoAtlasContextPathAllowed("src/main.class")).toBe(false);
  });
});
