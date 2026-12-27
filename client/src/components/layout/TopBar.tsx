import React, { useEffect, useRef, useState } from "react";
import { Link, NavLink } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, Code2, Link2, Loader2, LogOut, Menu, User, X } from "lucide-react";
import { useAuth } from "../../hooks/useAuth";
import {
  getGithubNotifications,
  markAllGithubNotificationsRead,
  markGithubNotificationRead,
} from "../../api/githubPlatform";
import { NavItems } from "../../types/navigation";
import { MascotLogo } from "../Logo";


interface TopBarProps {
  isDarkMode?: boolean;
  onToggleTheme?: () => void;
}

const TopBar: React.FC<TopBarProps> = () => {
  const { user, isAuthenticated, loginWithGithub, connectGithub, logout } = useAuth();
  const queryClient = useQueryClient();
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [authError, setAuthError] = useState("");

  const notificationsButtonRef = useRef<HTMLButtonElement>(null);
  const notificationsRef = useRef<HTMLDivElement>(null);
  const accountRef = useRef<HTMLDivElement>(null);

  const notifications = useQuery({
    queryKey: ["github-notifications", user?.id],
    queryFn: getGithubNotifications,
    enabled: isAuthenticated && Boolean(user),
    refetchInterval: 30_000,
  });
  const refreshNotifications = () =>
    queryClient.invalidateQueries({ queryKey: ["github-notifications", user?.id] });
  const readNotification = useMutation({
    mutationFn: markGithubNotificationRead,
    onSuccess: refreshNotifications,
  });
  const readAll = useMutation({
    mutationFn: markAllGithubNotificationsRead,
    onSuccess: refreshNotifications,
  });

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (notificationsRef.current && !notificationsRef.current.contains(target)) {
        setNotificationsOpen(false);
      }
      if (accountRef.current && !accountRef.current.contains(target)) {
        setAccountOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (notificationsOpen) notificationsButtonRef.current?.focus();
        setNotificationsOpen(false);
        setAccountOpen(false);
        setMobileNavOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [notificationsOpen]);

  const handleConnectGithub = async () => {
    setConnecting(true);
    setAuthError("");
    try {
      if (isAuthenticated) await connectGithub();
      else await loginWithGithub();
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : "Could not connect GitHub.");
    } finally {
      setConnecting(false);
    }
  };

  const handleLogout = async () => {
    setAccountOpen(false);
    try {
      await logout();
    } catch {
      // Local session is always cleared
    }
  };

  return (
    <header className="sticky top-0 z-40 h-16 shrink-0 border-b border-[#F1DFBD] bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex h-full max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-6">

        <div className="flex shrink-0 items-center gap-2.5">
          <button
            type="button"
            onClick={() => setMobileNavOpen((open) => !open)}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#F1DFBD] bg-white text-[#6E6254] transition hover:border-[#C2410C]/30 hover:text-[#21180F] md:hidden"
            aria-label={mobileNavOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={mobileNavOpen}
          >
            {mobileNavOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
          <NavLink
            to="/"
            className="group flex items-center gap-2.5 rounded-xl py-1 pr-1.5 transition hover:opacity-90"
            aria-label="GitCollab home"
          >
            <MascotLogo size="sm" />
            <span className="text-base font-extrabold tracking-tight text-[#21180F]">Git<span className="bg-gradient-to-r from-[#C2410C] to-[#F2B600] bg-clip-text text-transparent">Collab</span></span>
          </NavLink>
        </div>

        {/* 4-item navigation */}
        <nav aria-label="Main navigation" className="hidden min-w-0 items-center gap-1 md:flex">
          {NavItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.path}
                end={item.path === "/"}
                to={item.path}
                className={({ isActive }) =>
                  `inline-flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-[13px] font-medium transition-all ${
                    isActive
                      ? "bg-gradient-to-r from-[#C2410C]/10 to-[#F2B600]/10 font-semibold text-[#C2410C] ring-1 ring-[#C2410C]/20"
                      : "text-[#6E6254] hover:bg-[#FFF9ED] hover:text-[#21180F]"
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon size={15} strokeWidth={isActive ? 2.25 : 1.9} />
                    <span>{item.label}</span>
                  </>
                )}
              </NavLink>
            );
          })}
        </nav>

        {/* Notifications / GitHub connection / Account */}
        <div className="flex shrink-0 items-center gap-2.5">
          {isAuthenticated && user && (
            <div ref={notificationsRef} className="relative">
              <button
                ref={notificationsButtonRef}
                type="button"
                onClick={() => {
                  setAccountOpen(false);
                  setMobileNavOpen(false);
                  setNotificationsOpen((open) => !open);
                }}
                className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-[#F1DFBD] bg-[#FFF9ED] text-[#C2410C] transition hover:border-[#C2410C]/40 focus-visible:ring-2 focus-visible:ring-[#C2410C]/40"
                aria-label="Notifications"
                aria-expanded={notificationsOpen}
              >
                <Bell className="h-4 w-4" />
                {!!notifications.data?.unread && (
                  <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#C2410C] px-1 text-[9px] font-bold text-white">
                    {notifications.data.unread > 9 ? "9+" : notifications.data.unread}
                  </span>
                )}
              </button>
              {notificationsOpen && (
                <div className="absolute -right-12 top-11 z-50 w-[min(90vw,360px)] sm:right-0 overflow-hidden rounded-2xl border border-[#F1DFBD] bg-white shadow-xl">
                  <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                    <div>
                      <p className="text-sm font-semibold text-slate-900">Notifications</p>
                      <p className="text-[11px] text-slate-500">Contribution updates</p>
                    </div>
                    {notifications.data?.unread ? (
                      <button
                        type="button"
                        onClick={() => readAll.mutate()}
                        disabled={readAll.isPending}
                        className="text-xs font-semibold text-orange-700 hover:text-orange-900"
                      >
                        Mark all read
                      </button>
                    ) : null}
                  </div>
                  <div className="max-h-96 overflow-y-auto">
                    {notifications.isLoading ? (
                      <p className="p-4 text-sm text-slate-500">Loading updates…</p>
                    ) : notifications.data?.items.length ? (
                      notifications.data.items.map((item) => (
                        <Link
                          key={item.id}
                          to={item.href || "/activity"}
                          onClick={() => {
                            setNotificationsOpen(false);
                            if (!item.read_at) readNotification.mutate(item.id);
                          }}
                          className={`block border-b border-slate-100 px-4 py-3 transition hover:bg-orange-50 ${
                            item.read_at ? "bg-white" : "bg-orange-50/60"
                          }`}
                        >
                          <div className="flex items-start gap-2">
                            <span
                              className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                                item.read_at ? "bg-transparent" : "bg-[#C2410C]"
                              }`}
                            />
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-slate-800">{item.title}</p>
                              {item.body ? (
                                <p className="mt-0.5 line-clamp-2 text-xs leading-5 text-slate-500">
                                  {item.body}
                                </p>
                              ) : null}
                              <p className="mt-1 text-[10px] font-medium uppercase tracking-wide text-slate-400">
                                {item.type.replaceAll("_", " ")}
                              </p>
                            </div>
                          </div>
                        </Link>
                      ))
                    ) : (
                      <p className="p-5 text-sm text-slate-500">You’re up to date.</p>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
          {isAuthenticated ? (
            <div ref={accountRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotificationsOpen(false);
                  setAccountOpen((open) => !open);
                }}
                aria-label="Account menu"
                aria-expanded={accountOpen}
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#F1DFBD] bg-[#FFF9ED] text-xs font-semibold text-[#C2410C] transition hover:border-[#C2410C]/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C2410C]/40"
              >
                {user?.name ? user.name.charAt(0).toUpperCase() : <User className="h-4 w-4" />}
              </button>
              {accountOpen && (
                <div className="absolute right-0 top-11 z-50 w-56 overflow-hidden rounded-2xl border border-[#F1DFBD] bg-white p-1.5 shadow-lg shadow-[#21180F]/5">
                  {user && (
                    <div className="border-b border-[#F1DFBD] px-3 py-2.5">
                      <p className="truncate text-sm font-semibold text-[#21180F]">{user.name}</p>
                      <p className="truncate text-xs text-[#6E6254]">{user.email}</p>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => { setAccountOpen(false); void handleConnectGithub(); }}
                    disabled={connecting}
                    className="mt-1 flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-[#68677A] transition hover:bg-violet-50 hover:text-violet-700 disabled:opacity-50"
                  >
                    {connecting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Link2 className="h-3.5 w-3.5" />}
                    <span>Continue with GitHub</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="mt-1 flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-[#6E6254] transition hover:bg-rose-50 hover:text-rose-700"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Sign out</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void handleConnectGithub()}
              disabled={connecting}
              className="inline-flex h-9 items-center gap-2 rounded-xl bg-gradient-to-r from-[#C2410C] to-[#F2B600] px-4 text-xs font-semibold text-white shadow-sm shadow-[#C2410C]/20 transition hover:-translate-y-0.5 hover:shadow-md hover:shadow-[#C2410C]/25 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C2410C]/40 disabled:opacity-50"
            >
              {connecting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Code2 className="h-3.5 w-3.5" />}
              <span>Continue with GitHub</span>
            </button>
          )}
        </div>
      </div>

      {authError && (
        <div role="alert" className="border-b border-rose-200 bg-rose-50 px-4 py-2 text-center text-xs text-rose-700">
          {authError}
        </div>
      )}

      {/* Mobile navigation drawer */}
      {mobileNavOpen && (
        <nav
          aria-label="Mobile navigation"
          className="border-b border-[#F1DFBD] bg-white px-4 py-3 shadow-lg md:hidden"
        >
          <div className="grid grid-cols-2 gap-1.5">
            {NavItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.path}
                  end={item.path === "/"}
                  to={item.path}
                  onClick={() => setMobileNavOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-2 rounded-xl px-3 py-2.5 text-xs font-medium transition-colors ${
                      isActive
                        ? "bg-gradient-to-r from-[#C2410C]/10 to-[#F2B600]/10 font-semibold text-[#C2410C]"
                        : "text-[#6E6254] hover:bg-[#FFF9ED] hover:text-[#21180F]"
                    }`
                  }
                >
                  <Icon size={15} />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </div>
        </nav>
      )}
    </header>
  );
};

export default TopBar;
