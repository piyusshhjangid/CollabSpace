import React, { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../../hooks/useAuth";
import { Bell, LogOut, Moon, Sun, User } from "lucide-react";
import { getGithubNotifications, markAllGithubNotificationsRead, markGithubNotificationRead } from "../../api/githubPlatform";

interface TopBarProps {
  isDarkMode: boolean;
  onToggleTheme: () => void;
}

const TopBar: React.FC<TopBarProps> = ({
  isDarkMode,
  onToggleTheme,
}) => {
  const { user, logout } = useAuth();
  const queryClient = useQueryClient();
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const notifications = useQuery({ queryKey: ["github-notifications"], queryFn: getGithubNotifications, enabled: Boolean(user), refetchInterval: 30_000 });
  const refreshNotifications = () => queryClient.invalidateQueries({ queryKey: ["github-notifications"] });
  const readNotification = useMutation({ mutationFn: markGithubNotificationRead, onSuccess: refreshNotifications });
  const readAll = useMutation({ mutationFn: markAllGithubNotificationsRead, onSuccess: refreshNotifications });

  const handleLogout = async () => {
    try {
      await logout();
    } catch {
      // Even if network error occurs, local logout already cleans up
    }
  };

  return (
    <header className="relative z-40 flex h-16 shrink-0 items-center justify-between border-b border-zinc-200 bg-white px-4 sm:px-6">
      <p className="text-xs font-semibold uppercase tracking-[.16em] text-violet-600">Repository work</p>

      <div className="flex items-center gap-4">
        <div className="relative">
          <button type="button" onClick={() => setNotificationsOpen((open) => !open)} className="relative flex h-10 w-10 items-center justify-center rounded-full border border-zinc-200 bg-white text-zinc-600 shadow-sm transition hover:border-violet-300 hover:text-violet-700" aria-label="Notifications" aria-expanded={notificationsOpen}>
            <Bell className="h-4 w-4" />
            {!!notifications.data?.unread && <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-violet-600 px-1 text-[9px] font-bold text-white">{notifications.data.unread > 9 ? "9+" : notifications.data.unread}</span>}
          </button>
          {notificationsOpen && <div className="absolute right-0 top-12 z-50 w-[min(92vw,360px)] overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xl"><div className="flex items-center justify-between border-b border-zinc-100 px-4 py-3"><div><p className="text-sm font-semibold text-zinc-900">Notifications</p><p className="text-[11px] text-zinc-500">Contribution updates</p></div>{notifications.data?.unread ? <button type="button" onClick={() => readAll.mutate()} disabled={readAll.isPending} className="text-xs font-semibold text-violet-700 hover:text-violet-900">Mark all read</button> : null}</div><div className="max-h-96 overflow-y-auto">{notifications.isLoading ? <p className="p-4 text-sm text-zinc-500">Loading updates…</p> : notifications.data?.items.length ? notifications.data.items.map((item) => <Link key={item.id} to={item.href || "/activity"} onClick={() => { setNotificationsOpen(false); if (!item.read_at) readNotification.mutate(item.id); }} className={`block border-b border-zinc-100 px-4 py-3 transition hover:bg-violet-50 ${item.read_at ? "bg-white" : "bg-violet-50/60"}`}><div className="flex items-start gap-2"><span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${item.read_at ? "bg-transparent" : "bg-violet-600"}`}/><div className="min-w-0"><p className="text-sm font-semibold text-zinc-800">{item.title}</p>{item.body ? <p className="mt-0.5 line-clamp-2 text-xs leading-5 text-zinc-500">{item.body}</p> : null}<p className="mt-1 text-[10px] font-medium uppercase tracking-wide text-zinc-400">{item.type.replaceAll("_", " ")}</p></div></div></Link>) : <p className="p-5 text-sm text-zinc-500">You’re up to date.</p>}</div></div>}
        </div>
        <button
          type="button"
          onClick={onToggleTheme}
          role="switch"
          aria-checked={isDarkMode}
          aria-label="Dark theme"
          title={`Turn ${isDarkMode ? "off" : "on"} dark theme`}
          className="group flex h-10 items-center gap-2.5 rounded-full border border-zinc-200 bg-white py-1 pl-3 pr-2 text-xs font-semibold text-zinc-700 shadow-sm transition hover:border-violet-300 hover:bg-zinc-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2"
        >
          <span className="hidden sm:inline">{isDarkMode ? "Dark" : "Light"}</span>
          <span className={`relative flex h-7 w-12 items-center rounded-full p-0.5 transition-colors ${isDarkMode ? "bg-violet-600" : "bg-zinc-200"}`} aria-hidden="true">
            <span className={`theme-toggle-thumb flex h-6 w-6 items-center justify-center rounded-full bg-white text-violet-700 shadow-sm transition-transform duration-200 ${isDarkMode ? "translate-x-5" : "translate-x-0"}`}>
              {isDarkMode ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
            </span>
          </span>
        </button>

        {user && (
          <div className="hidden sm:flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-purple-100 text-purple-700 font-semibold text-xs">
              {user.name ? user.name.charAt(0).toUpperCase() : <User className="h-4 w-4" />}
            </div>
            <div className="text-left text-xs">
              <p className="font-medium text-zinc-900 leading-tight">{user.name}</p>
              <p className="text-zinc-500 leading-tight truncate max-w-[150px]">{user.email}</p>
            </div>
          </div>
        )}

        <button
          onClick={handleLogout}
          aria-label="Sign out"
          title="Sign out of CollabSpace"
          className="flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-600 transition hover:bg-zinc-50 hover:text-red-600 focus:outline-none focus:ring-2 focus:ring-zinc-400/20"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span>Sign out</span>
        </button>
      </div>
    </header>
  );
};

export default TopBar;
