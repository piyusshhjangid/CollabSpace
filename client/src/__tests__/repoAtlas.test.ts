import { describe, expect, it } from "vitest";
import { isRepoAtlasSchemaStale, REPO_ATLAS_SCHEMA_VERSION } from "../api/repoAtlas";

describe("RepoAtlas schema compatibility", () => {
  it("treats schema 7 as current and older snapshots as stale", () => {
    expect(REPO_ATLAS_SCHEMA_VERSION).toBe(7);
    expect(isRepoAtlasSchemaStale({ schemaVersion: 6 })).toBe(true);
    expect(isRepoAtlasSchemaStale({ schemaVersion: 7 })).toBe(false);
  });
});
