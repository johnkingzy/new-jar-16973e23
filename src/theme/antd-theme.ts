/**
 * The antd theme, and the only place it's defined.
 *
 * Imported by two callers that must agree exactly: the app's ConfigProvider and
 * `scripts/gen-antd-css.mjs`, which bakes the stylesheet at build time.
 */
import { theme } from "antd";
import type { ThemeConfig } from "antd";

export type ThemeMode = "light" | "dark";

/**
 * Calm editorial fintech palette (Wealthsimple warmth + Midday restraint).
 * Warm alabaster light mode, deep warm charcoal dark mode, subtle stone hairlines,
 * restrained sage/emerald positive accent. Keep in step with src/styles.css.
 */
const LIGHT = {
  bgLayout: "#faf9f6",
  bgContainer: "#ffffff",
  bgElevated: "#ffffff",
  text: "#191918",
  textSecondary: "#6e6d68",
  primary: "#191918",
  onPrimary: "#faf9f6",
  moneyIn: "#157f5c",
  moneyOut: "#191918",
  warning: "#b45309",
  error: "#b91c1c",
  border: "#e8e6e1",
  borderSecondary: "#f0eee9",
} as const;

const DARK = {
  bgLayout: "#111110",
  bgContainer: "#171715",
  bgElevated: "#1f1f1c",
  text: "#f4f3ef",
  textSecondary: "#9b9a94",
  primary: "#f4f3ef",
  onPrimary: "#111110",
  moneyIn: "#34d399",
  moneyOut: "#f4f3ef",
  warning: "#f59e0b",
  error: "#f87171",
  border: "#262623",
  borderSecondary: "#1e1e1b",
} as const;

export const CSS_VAR_KEY: Record<ThemeMode, string> = {
  light: "jar",
  dark: "jarDark",
};

const FONT_STACK =
  '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", ui-sans-serif, system-ui, sans-serif';

function baseTheme(mode: ThemeMode): ThemeConfig {
  const c = mode === "dark" ? DARK : LIGHT;

  return {
    cssVar: { key: CSS_VAR_KEY[mode] },
    hashed: false,
    algorithm: mode === "dark" ? theme.darkAlgorithm : theme.defaultAlgorithm,
    token: {
      colorPrimary: c.primary,
      colorSuccess: c.moneyIn,
      colorError: c.error,
      colorWarning: c.warning,
      colorInfo: c.textSecondary,
      colorLink: c.text,
      colorTextLightSolid: c.onPrimary,

      colorBgLayout: c.bgLayout,
      colorBgContainer: c.bgContainer,
      colorBgElevated: c.bgElevated,
      colorText: c.text,
      colorTextSecondary: c.textSecondary,
      colorBorder: c.border,
      colorBorderSecondary: c.borderSecondary,

      fontFamily: FONT_STACK,
      fontSize: 14,
      controlHeight: 40,
      borderRadius: 10,
      borderRadiusLG: 12,
      borderRadiusSM: 8,
      wireframe: false,
    },
    components: {
      Button: {
        borderRadius: 999,
        borderRadiusLG: 999,
        borderRadiusSM: 999,
        primaryColor: c.onPrimary,
        fontWeight: 500,
      },
      Card: { borderRadiusLG: 14 },
      Modal: { borderRadiusLG: 16 },
      Drawer: { borderRadiusLG: 16 },
      Segmented: { borderRadius: 10 },
      Input: { borderRadius: 10, borderRadiusLG: 10 },
      Select: { borderRadius: 10, borderRadiusLG: 10 },
      Tabs: {},
    },
  };
}

export function antdTheme(mode: ThemeMode): ThemeConfig {
  return { ...baseTheme(mode), zeroRuntime: true };
}

export function bakeTheme(mode: ThemeMode): ThemeConfig {
  return { ...baseTheme(mode), zeroRuntime: false };
}
