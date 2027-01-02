// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getPublicRepoAtlas } from "../api/repoAtlas";
import RepoAtlasPage from "../pages/RepoAtlasPage";

vi.mock("../context/WorkspaceContext", () => ({
  useWorkspace: () => ({ currentWorkspace: null }),
}));

vi.mock("../api/repoAtlas", () => ({
  getPublicRepoAtlas: vi.fn(),
  getRepoAtlas: vi.fn(),
  generatePublicRepoAtlas: vi.fn(),
  generateRepoAtlas: vi.fn(),
  advancePublicRepoAtlas: vi.fn(),
  advanceRepoAtlas: vi.fn(),
  exportRepositoryContext: vi.fn(),
}));

const ids = ["architecture", "flows", "context", "video-prompt"];
let client: QueryClient | undefined;

afterEach(() => {
  cleanup();
  client?.clear();
  vi.clearAllMocks();
});

async function renderWorkspace() {
  vi.mocked(getPublicRepoAtlas).mockResolvedValue({
    repository: { fullName: "example/repo", defaultBranch: "main", visibility: "public" },
    snapshot: null,
    job: null,
  });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/example/repo"]}>
        <Routes>
          <Route path="/:owner/:repo" element={<RepoAtlasPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const list = await screen.findByRole("tablist", { name: "Repository Intelligence outputs" });
  return within(list).getAllByRole("tab");
}

function expectActive(tabs: HTMLElement[], index: number) {
  tabs.forEach((tab, i) => {
    expect(tab.getAttribute("aria-selected")).toBe(String(i === index));
    expect(tab.tabIndex).toBe(i === index ? 0 : -1);
    const panel = document.getElementById(`ri-panel-${ids[i]}`);
    expect(panel?.hidden).toBe(i !== index);
  });
  expect(screen.getAllByRole("tabpanel")).toHaveLength(1);
}

describe("Repository Intelligence tab accessibility", () => {
  it("links all four tabs to existing panels with matching labels", async () => {
    const tabs = await renderWorkspace();
    expect(tabs).toHaveLength(4);
    tabs.forEach((tab, i) => {
      expect(tab.id).toBe(`ri-tab-${ids[i]}`);
      expect(tab.getAttribute("aria-controls")).toBe(`ri-panel-${ids[i]}`);
      const panel = document.getElementById(`ri-panel-${ids[i]}`);
      expect(panel?.getAttribute("role")).toBe("tabpanel");
      expect(panel?.getAttribute("aria-labelledby")).toBe(tab.id);
    });
    expectActive(tabs, 0);
  });

  it("selects and focuses each adjacent tab, wrapping in both directions", async () => {
    const tabs = await renderWorkspace();
    tabs[0].focus();
    for (const index of [1, 2, 3, 0]) {
      fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
      expect(document.activeElement).toBe(tabs[index]);
      expectActive(tabs, index);
    }
    for (const index of [3, 2, 1, 0]) {
      fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" });
      expect(document.activeElement).toBe(tabs[index]);
      expectActive(tabs, index);
    }
  });

  it("supports Home and End without intercepting unrelated keys", async () => {
    const tabs = await renderWorkspace();
    tabs[0].focus();
    fireEvent.keyDown(tabs[0], { key: "End" });
    expect(document.activeElement).toBe(tabs[3]);
    expectActive(tabs, 3);
    expect(fireEvent.keyDown(tabs[3], { key: "Tab" })).toBe(true);
    expect(fireEvent.keyDown(tabs[3], { key: "ArrowLeft", altKey: true })).toBe(true);
    expectActive(tabs, 3);
    fireEvent.keyDown(tabs[3], { key: "Home" });
    expect(document.activeElement).toBe(tabs[0]);
    expectActive(tabs, 0);
  });

  it("keeps click selection and roving tabIndex in sync", async () => {
    const tabs = await renderWorkspace();
    fireEvent.click(tabs[2]);
    expectActive(tabs, 2);
    fireEvent.click(tabs[1]);
    expectActive(tabs, 1);
  });
});
