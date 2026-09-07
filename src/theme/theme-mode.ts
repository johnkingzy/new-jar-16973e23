/**
 * Theme mode plumbing: everything about light/dark that isn't a component.
 *
 * Split out from ThemeProvider so that file exports a component and nothing else,
 * which is what React Fast Refresh needs to swap it without a full reload.
 */
import { createContext, useContext } from "react";
import type { ThemeMode } from "./antd-theme";

export const THEME_STORAGE_KEY = "money-jar-theme";

/**
 * Runs before first paint so the Tailwind layer doesn't flash light before the
 * stored preference is read. Inlined into the document head rather than imported,
 * because anything module-shaped arrives too late to matter.
 *
 * antd's own light/dark scope still follows React state, so a light-mode user sees
 * antd chrome settle on hydration. That's the behaviour the app already had. The
 * real fix is a cookie read during SSR; see docs/design-overhaul.md.
 */
export const THEME_INIT_SCRIPT = `(function(){try{var m=localStorage.getItem('${THEME_STORAGE_KEY}');var d=m!=='light';document.documentElement.classList.toggle('dark',d);document.documentElement.style.colorScheme=d?'dark':'light';}catch(e){}})();`;

export type ThemeContextValue = {
  mode: ThemeMode;
  toggle: () => void;
};

export const ThemeContext = createContext<ThemeContextValue | null>(null);

export function useThemeMode(): ThemeContextValue {
  const value = useContext(ThemeContext);
  if (!value) throw new Error("useThemeMode must be used inside <AppThemeProvider>");
  return value;
}

/** The class and colour-scheme hint the CSS layer keys off. */
export function applyMode(mode: ThemeMode) {
  document.documentElement.classList.toggle("dark", mode === "dark");
  document.documentElement.style.colorScheme = mode;
}
