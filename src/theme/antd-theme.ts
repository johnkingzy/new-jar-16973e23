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

/**
 * Warm paper and ink. Ordinary buttons are ink. Money in and money out keep
 * their own colours, and those are the only accents. Hex because antd derives
 * its palettes from these values. Keep them in step with src/styles.css.
 */
const LIGHT = {
  bgLayout: "#f4efe6",
  bgContainer: "#fbf8f3",
  bgElevated: "#fbf8f3",
  text: "#1c1915",
  textSecondary: "#6b645c",
  primary: "#1c1915",
  onPrimary: "#fbf8f3",
  moneyIn: "#0e7a56",
  moneyOut: "#b54832",
  warning: "#8a6112",
  error: "#b54832",
  border: "rgba(28, 25, 21, 0.12)",
  borderSecondary: "rgba(28, 25, 21, 0.08)",
} as const;

const DARK = {
  bgLayout: "#141210",
  bgContainer: "#1c1916",
  bgElevated: "#24201c",
  text: "#f3efe6",
  textSecondary: "#b7aea4",
  primary: "#f3efe6",
  onPrimary: "#141210",
  moneyIn: "#7ddec0",
  moneyOut: "#ff9a86",
  warning: "#e6c36a",
  error: "#ff9a86",
  border: "rgba(243, 239, 230, 0.14)",
  borderSecondary: "rgba(243, 239, 230, 0.08)",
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

const FONT_STACK = '"DM Sans", ui-sans-serif, system-ui, sans-serif';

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
      // Generous by antd's standards. This is a phone-first app where the main
      // actions are money in and money out, and 32px controls are a miss.
      controlHeight: 44,
      borderRadius: 12,
      borderRadiusLG: 16,
      borderRadiusSM: 10,
      wireframe: false,
    },
    components: {
      Button: { borderRadius: 12, borderRadiusLG: 12, borderRadiusSM: 10 },
      Card: { borderRadiusLG: 16 },
      Modal: { borderRadiusLG: 16 },
      Drawer: { borderRadiusLG: 16 },
      Segmented: { borderRadius: 10 },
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
