import { useEffect, useState, type ReactNode } from "react";
import { Outlet } from "react-router-dom";
import TopBar from "./TopBar";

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
    </div>
  );
}
