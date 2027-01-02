export interface HandleTopBarEscapeOptions {
  wasAccountOpen: boolean;
  wasMobileNavOpen: boolean;
  closeAccount: () => void;
  closeMobileNav: () => void;
  focusAccountTrigger: () => void;
  focusMobileNavTrigger: () => void;
}

export function handleTopBarEscape(options: HandleTopBarEscapeOptions): boolean {
  if (!options.wasAccountOpen && !options.wasMobileNavOpen) return false;
  options.closeAccount();
  options.closeMobileNav();
  if (options.wasAccountOpen) {
    options.focusAccountTrigger();
  } else if (options.wasMobileNavOpen) {
    options.focusMobileNavTrigger();
  }
  return true;
}
