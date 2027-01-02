// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import GithubTasksPage from "../pages/GithubTasksPage";

vi.mock("../context/WorkspaceContext", () => ({
  useWorkspace: () => ({
    currentWorkspace: { id: "w1", name: "Demo", role: "OWNER" },
    realtimeStatus: "live",
  }),
}));

vi.mock("../hooks/useAuth", () => ({
  useAuth: () => ({
    user: { id: "u1", name: "Harshit", email: "harshit@example.com" },
    isAuthenticated: true,
    isInitializing: false,
  }),
}));

vi.mock("../api/githubPlatform", () => ({
  createGithubTask: vi.fn(),
  getConnectedGithubRepositories: vi.fn().mockResolvedValue([]),
  getGithubTasks: vi.fn().mockResolvedValue({ items: [], total: 0 }),
  resolveGithubTask: vi.fn(),
}));

vi.mock("../api/githubDiscovery", () => ({
  getDiscoveryIssues: vi.fn().mockResolvedValue({
    items: [],
    total: 0,
    page: 1,
    limit: 20,
    tab: "for-you",
    rateLimitRemaining: 28,
  }),
  saveIssue: vi.fn(),
  unsaveIssue: vi.fn(),
  sendIssueFeedback: vi.fn(),
  getContributorProfile: vi.fn().mockResolvedValue({
    profile: {
      id: "p1",
      userId: "u1",
      technologies: ["React"],
      topics: ["ui"],
      experienceLevel: "INTERMEDIATE",
      learningGoals: [],
      preferredIssueTypes: ["good first issue"],
      experienceSummary: null,
      inferredFromGithub: false,
      lastSyncedAt: null,
      githubUsername: "harshittDEV",
      connectedRepositoriesCount: 0,
    },
  }),
  updateContributorProfile: vi.fn(),
  syncContributorProfile: vi.fn(),
}));

function renderGithubTasksPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/issues"]}>
        <GithubTasksPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
});

describe("GithubTasksPage contributor profile button", () => {
  it("renders a focusable button containing the decorative icon and label together", () => {
    renderGithubTasksPage();

    const profileButton = screen.getByRole("button", { name: "Edit contributor profile" });
    expect(profileButton.getAttribute("type")).toBe("button");

    const icon = profileButton.querySelector("svg");
    expect(icon).not.toBeNull();
    expect(icon?.getAttribute("aria-hidden")).toBe("true");
    expect(profileButton.textContent).toContain("Edit contributor profile");

    profileButton.focus();
    expect(document.activeElement).toBe(profileButton);
  });

  it("opens the contributor profile modal when clicked", async () => {
    renderGithubTasksPage();

    const profileButton = screen.getByRole("button", { name: "Edit contributor profile" });
    fireEvent.click(profileButton);

    expect(await screen.findByRole("heading", { name: "AI Contributor Profile" })).toBeTruthy();
  });
});
