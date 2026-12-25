import React from "react";
import { Link } from "react-router-dom";

interface LogoProps {
  size?: "sm" | "md" | "lg";
  variant?: "symbol" | "wordmark";
  showText?: boolean;
  showSubtitle?: boolean;
  subtitle?: string;
  asLink?: boolean;
  to?: string;
  className?: string;
}

export const LogoIcon: React.FC<{ size?: "sm" | "md" | "lg"; className?: string }> = ({
  size = "md",
  className = "",
}) => {
  const containerSizes = {
    sm: "h-9 w-9 rounded-xl",
    md: "h-10 w-10 rounded-xl",
    lg: "h-14 w-14 rounded-2xl",
  };

  return (
    <div
      className={`relative flex shrink-0 items-center justify-center overflow-hidden bg-[#07081a] p-1 shadow-sm ring-1 ring-white/10 transition-transform duration-200 group-hover:scale-105 ${containerSizes[size]} ${className}`}
    >
      <img
        src="/brand/gitcollab-symbol.png"
        alt="GitCollab"
        className="h-full w-full object-contain"
      />
    </div>
  );
};

export const LogoWordmark: React.FC<{ size?: "sm" | "md" | "lg"; className?: string }> = ({
  size = "md",
  className = "",
}) => {
  const sizes = {
    sm: "h-10 w-10 rounded-xl",
    md: "h-16 w-16 rounded-2xl",
    lg: "h-24 w-24 rounded-3xl",
  };

  return (
    <div
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden bg-[#07081a] p-1.5 shadow-md ring-1 ring-white/10 ${sizes[size]} ${className}`}
    >
      <img
        src="/brand/gitcollab-logo.png"
        alt="GitCollab"
        className="h-full w-full object-contain"
      />
    </div>
  );
};

export const Logo: React.FC<LogoProps> = ({
  size = "md",
  variant = "symbol",
  showText = true,
  showSubtitle = false,
  subtitle = "Understand code",
  asLink = false,
  to = "/",
  className = "",
}) => {
  const textSizes = {
    sm: "text-[15px]",
    md: "text-base",
    lg: "text-2xl",
  };

  const content =
    variant === "wordmark" ? (
      <LogoWordmark size={size} className={className} />
    ) : (
      <div className={`group flex items-center gap-2.5 ${className}`}>
        <LogoIcon size={size} />
        {showText && (
          <div className="min-w-0">
            <span
              className={`block font-bold tracking-tight text-slate-900 dark:text-white ${textSizes[size]}`}
            >
              GitCollab
            </span>
            {showSubtitle && subtitle && (
              <span className="block text-[10px] font-semibold tracking-wider uppercase text-violet-600 dark:text-violet-400">
                {subtitle}
              </span>
            )}
          </div>
        )}
      </div>
    );

  if (asLink) {
    return (
      <Link
        to={to}
        className="inline-flex items-center rounded-xl transition hover:opacity-90"
        aria-label="GitCollab home"
      >
        {content}
      </Link>
    );
  }

  return content;
};

export default Logo;
