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
 * Runs before first paint so the Tailwind layer doesn't flash the wrong mode
 * before the stored preference is read. Inlined into the document head rather
 * than imported, because anything module-shaped arrives too late to matter.
 *
 * antd's own light/dark scope still follows React state, so a light-mode user sees
 * antd chrome settle on hydration. That's the behaviour the app already had. The
 * real fix is a cookie read during SSR; see docs/design-overhaul.md.
 */
export const THEME_INIT_SCRIPT = `(function(){try{var m=localStorage.getItem('${THEME_STORAGE_KEY}');var d=m!=='light';var r=document.documentElement;r.classList.toggle('dark',d);r.classList.toggle('jarDark',d);r.classList.toggle('jar',!d);r.style.colorScheme=d?'dark':'light';}catch(e){}})();`;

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
  const root = document.documentElement;
  const dark = mode === "dark";
  root.classList.toggle("dark", dark);
  // antd cssVar tokens live on `.jar` / `.jarDark`. Put them on <html> so
  // Select/DatePicker menus portaled to document.body still have colours
  // and option height, instead of rendering blank labels.
  root.classList.toggle("jarDark", dark);
  root.classList.toggle("jar", !dark);
  root.style.colorScheme = mode;
}
