import { useEffect, useState, type ReactNode } from "react";
import { Link, Outlet } from "react-router-dom";
import TopBar from "./TopBar";
import { LogoIcon } from "../Logo";

export default function AppLayout({ children }: { children?: ReactNode }) {
  const [isDarkMode, setIsDarkMode] = useState(() => {
    try {
      const savedTheme = localStorage.getItem("collabspace-theme");
      return savedTheme ? savedTheme === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
    } catch {
      return false;
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle("dark", isDarkMode);
    document.documentElement.style.colorScheme = isDarkMode ? "dark" : "light";
    try {
      localStorage.setItem("collabspace-theme", isDarkMode ? "dark" : "light");
    } catch {
      // Storage unavailable
    }
  }, [isDarkMode]);

  return (
    <div className="flex min-h-screen flex-col bg-[#f6f7fb] text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <TopBar isDarkMode={isDarkMode} onToggleTheme={() => setIsDarkMode((prev) => !prev)} />
      <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 sm:py-8">
        {children ?? <Outlet />}
      </main>
      <footer className="border-t border-slate-200/80 bg-white px-4 py-5 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400 sm:px-6">
        <div className="mx-auto flex max-w-[1600px] flex-col items-center justify-between gap-3 sm:flex-row">
          <div className="flex items-center gap-2.5">
            <LogoIcon size="sm" />
            <span className="font-semibold text-slate-800 dark:text-slate-200">GitCollab</span>
            <span>· Understand code. Find opportunities. Contribute better.</span>
          </div>
          <nav aria-label="Footer navigation" className="flex items-center gap-4">
            <Link to="/" className="hover:text-violet-700 dark:hover:text-violet-400">Architecture</Link>
            <Link to="/context" className="hover:text-violet-700 dark:hover:text-violet-400">Context</Link>
            <Link to="/issues" className="hover:text-violet-700 dark:hover:text-violet-400">Issues</Link>
            <Link to="/profile" className="hover:text-violet-700 dark:hover:text-violet-400">Profile</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
