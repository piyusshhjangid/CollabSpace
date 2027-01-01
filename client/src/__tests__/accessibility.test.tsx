import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockUseQuery = vi.fn();

vi.mock("@tanstack/react-query", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-query")>();
  return {
    ...actual,
    useQuery: (...args: unknown[]) => mockUseQuery(...args),
  };
});

import PublicIssueContextPage from "../pages/PublicIssueContextPage";
import { handleTopBarEscape } from "../components/layout/topBarEscape";

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return renderToStaticMarkup(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/octocat/hello-world/issues/137"]}>
        <Routes>
          <Route
            path="/:owner/:repo/issues/:number"
            element={<PublicIssueContextPage />}
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Issue #137 - PublicIssueContextPage accessibility", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders loading state with role='status' and aria-live='polite'", () => {
    mockUseQuery.mockReturnValue({
      isLoading: true,
      isError: false,
      data: undefined,
      error: null,
      refetch: vi.fn(),
    });

    const html = renderPage();
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain("Loading issue context");
  });

  it("renders error state with role='alert'", () => {
    mockUseQuery.mockReturnValue({
      isLoading: false,
      isError: true,
      data: undefined,
      error: new Error("Failed to fetch issue context"),
      refetch: vi.fn(),
    });

    const html = renderPage();
    expect(html).toContain('role="alert"');
    expect(html).toContain("Failed to fetch issue context");
    expect(html).toContain("Retry");
  });
});

describe("Issue #137 - TopBar Escape focus restoration", () => {
  it("restores focus to the account trigger when account menu closes via Escape", () => {
    const focusAccountTrigger = vi.fn();
    const focusMobileNavTrigger = vi.fn();
    const closeAccount = vi.fn();
    const closeMobileNav = vi.fn();

    const handled = handleTopBarEscape({
      wasAccountOpen: true,
      wasMobileNavOpen: false,
      closeAccount,
      closeMobileNav,
      focusAccountTrigger,
      focusMobileNavTrigger,
    });

    expect(handled).toBe(true);
    expect(closeAccount).toHaveBeenCalledTimes(1);
    expect(closeMobileNav).toHaveBeenCalledTimes(1);
    expect(focusAccountTrigger).toHaveBeenCalledTimes(1);
    expect(focusMobileNavTrigger).not.toHaveBeenCalled();
  });

  it("restores focus to the mobile nav trigger when mobile menu closes via Escape", () => {
    const focusAccountTrigger = vi.fn();
    const focusMobileNavTrigger = vi.fn();
    const closeAccount = vi.fn();
    const closeMobileNav = vi.fn();

    const handled = handleTopBarEscape({
      wasAccountOpen: false,
      wasMobileNavOpen: true,
      closeAccount,
      closeMobileNav,
      focusAccountTrigger,
      focusMobileNavTrigger,
    });

    expect(handled).toBe(true);
    expect(closeAccount).toHaveBeenCalledTimes(1);
    expect(closeMobileNav).toHaveBeenCalledTimes(1);
    expect(focusMobileNavTrigger).toHaveBeenCalledTimes(1);
    expect(focusAccountTrigger).not.toHaveBeenCalled();
  });

  it("does not steal focus when Escape is pressed with both menus closed", () => {
    const focusAccountTrigger = vi.fn();
    const focusMobileNavTrigger = vi.fn();
    const closeAccount = vi.fn();
    const closeMobileNav = vi.fn();

    const handled = handleTopBarEscape({
      wasAccountOpen: false,
      wasMobileNavOpen: false,
      closeAccount,
      closeMobileNav,
      focusAccountTrigger,
      focusMobileNavTrigger,
    });

    expect(handled).toBe(false);
    expect(closeAccount).not.toHaveBeenCalled();
    expect(closeMobileNav).not.toHaveBeenCalled();
    expect(focusAccountTrigger).not.toHaveBeenCalled();
    expect(focusMobileNavTrigger).not.toHaveBeenCalled();
  });
});
