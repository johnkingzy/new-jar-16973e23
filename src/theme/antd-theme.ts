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
 * Moni-inspired Personal Finance Palette:
 * - Signature Acid Lime (#D5FF40) with Jet Black (#0C0D0B) ink for primary CTAs
 * - Electric Lavender (#C595FF) secondary accent
 * - Deep Matte Charcoal Dark (#0D0E0C / #181A16) & Crisp Off-White Light (#F5F6F2 / #FFFFFF)
 * Keep in step with src/styles.css.
 */
const LIGHT = {
  bgLayout: "#f5f6f2",
  bgContainer: "#ffffff",
  bgElevated: "#ffffff",
  text: "#0d0e0c",
  textSecondary: "#52554e",
  primary: "#d5ff40",
  onPrimary: "#0c0d0b",
  moneyIn: "#15803d",
  moneyOut: "#0d0e0c",
  warning: "#d97706",
  error: "#dc2626",
  border: "#e4e6df",
  borderSecondary: "#eef0ea",
} as const;

const DARK = {
  bgLayout: "#0d0e0c",
  bgContainer: "#181a16",
  bgElevated: "#222520",
  text: "#ffffff",
  textSecondary: "#b5b9b0",
  primary: "#d5ff40",
  onPrimary: "#0c0d0b",
  moneyIn: "#86efac",
  moneyOut: "#ffffff",
  warning: "#fbbf24",
  error: "#f87171",
  border: "rgba(255, 255, 255, 0.09)",
  borderSecondary: "rgba(255, 255, 255, 0.06)",
} as const;

export const CSS_VAR_KEY: Record<ThemeMode, string> = {
  light: "jar",
  dark: "jarDark",
};

const FONT_STACK =
  '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", ui-sans-serif, system-ui, sans-serif';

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
      borderRadius: 12,
      borderRadiusLG: 18,
      borderRadiusSM: 8,
      wireframe: false,
    },
    components: {
      Button: {
        borderRadius: 999,
        borderRadiusLG: 999,
        borderRadiusSM: 999,
        primaryColor: c.onPrimary,
        fontWeight: 600,
      },
      Card: { borderRadiusLG: 20 },
      Modal: { borderRadiusLG: 22 },
      Drawer: { borderRadiusLG: 22 },
      Segmented: { borderRadius: 12 },
      Input: { borderRadius: 12, borderRadiusLG: 12 },
      Select: { borderRadius: 12, borderRadiusLG: 12 },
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
