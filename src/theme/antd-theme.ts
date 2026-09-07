/**
 * The antd theme, and the only place it's defined.
 *
 * Imported by two callers that must agree exactly: the app's ConfigProvider and
 * `scripts/gen-antd-css.mjs`, which bakes the stylesheet at build time. If the two
 * ever drift, the baked CSS stops matching the class names the app renders and
 * components come out unstyled. Same reason `hashed`, `cssVar` and `zeroRuntime`
 * live here rather than at the call site.
 *
 * Colours are hex because antd derives its ten-step palettes from them and its
 * parser doesn't read `oklch()`. They're generated from the source palette in
 * src/styles.css by `node scripts/oklch-to-hex.mjs` — change styles.css, re-run
 * it, paste the result here.
 */
import { theme } from "antd";
import type { ThemeConfig } from "antd";

export type ThemeMode = "light" | "dark";

/** Warm paper and deep ink, with the jar's teal as the primary. */
const LIGHT = {
  bgLayout: "#f7f5ec",
  bgContainer: "#ffffff",
  bgElevated: "#ffffff",
  text: "#181f2e",
  textSecondary: "#515866",
  primary: "#008969",
  moneyIn: "#00885e",
  moneyOut: "#bd432f",
  warning: "#c39900",
  error: "#cc272e",
  border: "rgba(24, 31, 46, 0.14)",
  borderSecondary: "rgba(24, 31, 46, 0.08)",
} as const;

const DARK = {
  bgLayout: "#0e141f",
  bgContainer: "#1b212f",
  bgElevated: "#161d2a",
  text: "#f3f5f9",
  textSecondary: "#b1b7c5",
  primary: "#36e6bc",
  moneyIn: "#46eeb3",
  moneyOut: "#ff866e",
  warning: "#f2cf3b",
  error: "#f75d59",
  border: "rgba(255, 255, 255, 0.16)",
  borderSecondary: "rgba(255, 255, 255, 0.08)",
} as const;

/**
 * One CSS variable scope per mode. antd writes the variable definitions under a
 * class derived from this key, so the bake has to emit both and the app has to ask
 * for the matching one.
 */
export const CSS_VAR_KEY: Record<ThemeMode, string> = {
  light: "jar",
  dark: "jarDark",
};

const FONT_STACK = '"Quicksand", ui-rounded, ui-sans-serif, system-ui, sans-serif';

function baseTheme(mode: ThemeMode): ThemeConfig {
  const c = mode === "dark" ? DARK : LIGHT;

  return {
    cssVar: { key: CSS_VAR_KEY[mode] },
    // Only one antd version in the bundle, so the hash suffix is dead weight.
    hashed: false,
    algorithm: mode === "dark" ? theme.darkAlgorithm : theme.defaultAlgorithm,
    token: {
      colorPrimary: c.primary,
      // Money in is the success colour and money out is the error colour, on
      // purpose: it keeps one meaning for green and red across the whole app.
      colorSuccess: c.moneyIn,
      colorError: c.error,
      colorWarning: c.warning,
      colorInfo: c.primary,

      colorBgLayout: c.bgLayout,
      colorBgContainer: c.bgContainer,
      colorBgElevated: c.bgElevated,
      colorText: c.text,
      colorTextSecondary: c.textSecondary,
      colorBorder: c.border,
      colorBorderSecondary: c.borderSecondary,

      fontFamily: FONT_STACK,
      fontSize: 15,
      // Generous by antd's standards. This is a phone-first app where the main
      // actions are money in and money out, and 32px controls are a miss.
      controlHeight: 44,
      borderRadius: 14,
      borderRadiusLG: 20,
      borderRadiusSM: 10,
      wireframe: false,
    },
    components: {
      // Pills, matching the existing btn-jar look: radius at half the control
      // height rather than an arbitrary large number, so multi-line buttons don't
      // turn into lozenges.
      Button: { borderRadius: 22, borderRadiusLG: 26, borderRadiusSM: 16 },
      Card: { borderRadiusLG: 28 },
      Modal: { borderRadiusLG: 28 },
      Drawer: {},
      Segmented: { borderRadius: 999 },
      Tabs: {},
    },
  };
}

/**
 * What the app runs.
 *
 * `zeroRuntime` means antd generates no styles while rendering; it expects the
 * stylesheet to already be on the page. That's what makes antd work under
 * TanStack Start's streaming SSR: the document head is flushed before any
 * component renders, so there is no window in which to extract a style cache.
 * No cache, no problem.
 */
export function antdTheme(mode: ThemeMode): ThemeConfig {
  return { ...baseTheme(mode), zeroRuntime: true };
}

/**
 * What the build-time bake runs. Identical apart from `zeroRuntime`, which has to
 * be off here or antd emits the CSS variable layer and none of the rules that
 * consume it, leaving every component unstyled.
 */
export function bakeTheme(mode: ThemeMode): ThemeConfig {
  return { ...baseTheme(mode), zeroRuntime: false };
}
