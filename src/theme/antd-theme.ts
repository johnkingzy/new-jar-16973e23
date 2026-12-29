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
 * Tactile High-Craft Precision:
 * - Dark: Refined Obsidian (#0A0A0B canvas, #131316 cards, #FAFAFA inverted primary)
 * - Light: Warm Alabaster Stationery (#F9F8F4 canvas, #FFFFFF cards, #114B32 forest primary)
 * Keep in step with src/styles.css.
 */
const LIGHT = {
  bgLayout: "#f9f8f4",
  bgContainer: "#ffffff",
  bgElevated: "#ffffff",
  text: "#141413",
  textSecondary: "#4a4944",
  primary: "#114b32",
  onPrimary: "#ffffff",
  moneyIn: "#114b32",
  moneyOut: "#141413",
  warning: "#b45309",
  error: "#b91c1c",
  border: "#e6e4dd",
  borderSecondary: "#efede7",
} as const;

const DARK = {
  bgLayout: "#0a0a0b",
  bgContainer: "#131316",
  bgElevated: "#19191e",
  text: "#fafafa",
  textSecondary: "#b4b4c0",
  primary: "#fafafa",
  onPrimary: "#09090b",
  moneyIn: "#10b981",
  moneyOut: "#fafafa",
  warning: "#f59e0b",
  error: "#ef4444",
  border: "rgba(255, 255, 255, 0.07)",
  borderSecondary: "rgba(255, 255, 255, 0.05)",
} as const;

export const CSS_VAR_KEY: Record<ThemeMode, string> = {
  light: "jar",
  dark: "jarDark",
};

const FONT_STACK =
  '"Hanken Grotesk", -apple-system, BlinkMacSystemFont, "Segoe UI", ui-sans-serif, system-ui, sans-serif';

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
      fontSize: 15,
      controlHeight: 42,
      borderRadius: 8,
      borderRadiusLG: 12,
      borderRadiusSM: 6,
      wireframe: false,
    },
    components: {
      Button: {
        borderRadius: 8,
        borderRadiusLG: 10,
        borderRadiusSM: 6,
        primaryColor: c.onPrimary,
        fontWeight: 500,
      },
      Card: { borderRadiusLG: 12 },
      Modal: { borderRadiusLG: 16 },
      Drawer: { borderRadiusLG: 16 },
      Segmented: { borderRadius: 8 },
      Input: { borderRadius: 8, borderRadiusLG: 8 },
      Select: { borderRadius: 8, borderRadiusLG: 8 },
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
