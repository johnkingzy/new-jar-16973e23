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
 * Obsidian Dark (default) + clean Light counterpart.
 * Hex because antd derives its palettes from these values. Keep them in step
 * with src/styles.css.
 */
const LIGHT = {
  bgLayout: "#f4f5f9",
  bgContainer: "#ffffff",
  bgElevated: "#ffffff",
  text: "#0d0f14",
  textSecondary: "#616878",
  primary: "#e8562a",
  onPrimary: "#ffffff",
  moneyIn: "#0f8a67",
  moneyOut: "#0d0f14",
  warning: "#d97706",
  error: "#dc3c4d",
  border: "rgba(13, 15, 20, 0.10)",
  borderSecondary: "rgba(13, 15, 20, 0.06)",
} as const;

const DARK = {
  bgLayout: "#08080b",
  bgContainer: "#121318",
  bgElevated: "#1a1c24",
  text: "#f4f5f7",
  textSecondary: "#8f95a3",
  primary: "#f25c2a",
  onPrimary: "#ffffff",
  moneyIn: "#34d399",
  moneyOut: "#f4f5f7",
  warning: "#fb923c",
  error: "#fb7185",
  border: "rgba(255, 255, 255, 0.09)",
  borderSecondary: "rgba(255, 255, 255, 0.06)",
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

const FONT_STACK = '"Outfit", ui-sans-serif, system-ui, sans-serif';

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
      // Generous by antd's standards. Phone-first controls matching the Obsidian UI Kit.
      controlHeight: 46,
      borderRadius: 14,
      borderRadiusLG: 20,
      borderRadiusSM: 10,
      wireframe: false,
    },
    components: {
      Button: { borderRadius: 14, borderRadiusLG: 16, borderRadiusSM: 10 },
      Card: { borderRadiusLG: 20 },
      Modal: { borderRadiusLG: 22 },
      Drawer: { borderRadiusLG: 24 },
      Segmented: { borderRadius: 12 },
      Input: { borderRadius: 14, borderRadiusLG: 14 },
      Select: { borderRadius: 14, borderRadiusLG: 14 },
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
