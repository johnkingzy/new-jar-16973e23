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
 * Midday-inspired monochrome palette.
 * High-contrast monochrome primary actions, crisp 1px hairline borders,
 * restrained emerald/amber/crimson semantics. Keep in step with src/styles.css.
 */
const LIGHT = {
  bgLayout: "#ffffff",
  bgContainer: "#ffffff",
  bgElevated: "#ffffff",
  text: "#121212",
  textSecondary: "#666666",
  primary: "#121212",
  onPrimary: "#ffffff",
  moneyIn: "#059669",
  moneyOut: "#121212",
  warning: "#d97706",
  error: "#dc2626",
  border: "#e5e5e5",
  borderSecondary: "#efefef",
} as const;

const DARK = {
  bgLayout: "#0c0c0c",
  bgContainer: "#121212",
  bgElevated: "#181818",
  text: "#f5f5f5",
  textSecondary: "#878787",
  primary: "#f5f5f5",
  onPrimary: "#0c0c0c",
  moneyIn: "#10b981",
  moneyOut: "#f5f5f5",
  warning: "#f59e0b",
  error: "#ef4444",
  border: "#222222",
  borderSecondary: "#1a1a1a",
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
      controlHeight: 36,
      borderRadius: 6,
      borderRadiusLG: 8,
      borderRadiusSM: 4,
      wireframe: false,
    },
    components: {
      Button: {
        borderRadius: 6,
        borderRadiusLG: 6,
        borderRadiusSM: 4,
        primaryColor: c.onPrimary,
        fontWeight: 500,
      },
      Card: { borderRadiusLG: 8 },
      Modal: { borderRadiusLG: 10 },
      Drawer: { borderRadiusLG: 10 },
      Segmented: { borderRadius: 6 },
      Input: { borderRadius: 6, borderRadiusLG: 6 },
      Select: { borderRadius: 6, borderRadiusLG: 6 },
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
