import { useCallback, useEffect, useState, type ReactNode } from "react";
import { App as AntdApp, ConfigProvider } from "antd";
import { antdTheme, type ThemeMode } from "@/theme/antd-theme";
import { applyMode, ThemeContext, THEME_STORAGE_KEY } from "@/theme/theme-mode";

export function AppThemeProvider({ children }: { children: ReactNode }) {
  // Obsidian dark is the default and the server renders that. Reading storage in an effect
  // keeps SSR and the first client render identical, which is what hydration needs.
  const [mode, setMode] = useState<ThemeMode>("dark");

  useEffect(() => {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    const next: ThemeMode = stored === "light" ? "light" : "dark";
    setMode(next);
    applyMode(next);
  }, []);

  const toggle = useCallback(() => {
    setMode((current) => {
      const next: ThemeMode = current === "dark" ? "light" : "dark";
      applyMode(next);
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
      return next;
    });
  }, []);

  return (
    <ThemeContext.Provider value={{ mode, toggle }}>
      {/* AntdApp supplies the message/notification/modal contexts, so those can be
          called from hooks instead of the static imports that miss the theme. */}
      <ConfigProvider
        theme={antdTheme(mode)}
        getPopupContainer={(trigger) =>
          typeof document === "undefined" ? (trigger as HTMLElement) : document.body
        }
      >
        <AntdApp>{children}</AntdApp>
      </ConfigProvider>
    </ThemeContext.Provider>
  );
}
