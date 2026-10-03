/**
 * Converts the `oklch()` palette in src/styles.css to hex.
 *
 * antd's colour parser doesn't understand `oklch()`, and it needs real values to
 * derive the ten-step palettes behind colorPrimary, colorSuccess and friends. So
 * the tokens get committed as hex, generated here rather than eyeballed.
 *
 * Run: node scripts/oklch-to-hex.mjs
 *
 * The live palette is hex, written by hand in src/styles.css and
 * src/theme/antd-theme.ts. The tuples below are the older cool palette this
 * script used to feed. Don't paste its output over the current theme.
 */

function oklchToHex(L, C, hDeg) {
  const h = (hDeg * Math.PI) / 180;
  const a = C * Math.cos(h);
  const b = C * Math.sin(h);

  // OKLab -> non-linear LMS
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  // LMS -> linear sRGB
  const lin = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];

  const channel = (v) => {
    const encoded = v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
    const clamped = Math.min(1, Math.max(0, encoded));
    return Math.round(clamped * 255);
  };

  const [r, g, bb] = lin.map(channel);
  return `#${[r, g, bb].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
}

const LIGHT = {
  background: [0.975, 0.004, 260],
  foreground: [0.25, 0.012, 260],
  card: [1, 0, 0],
  popover: [1, 0, 0],
  primary: [0.58, 0.22, 264],
  secondary: [0.95, 0.008, 260],
  mutedForeground: [0.5, 0.02, 260],
  accent: [0.93, 0.035, 264],
  destructive: [0.55, 0.2, 25],
  moneyIn: [0.58, 0.13, 165],
  moneyOut: [0.58, 0.16, 32],
  stateLow: [0.72, 0.12, 85],
  stateFunded: [0.62, 0.13, 165],
};

const DARK = {
  background: [0.18, 0.02, 260],
  foreground: [0.97, 0.005, 260],
  card: [0.24, 0.025, 260],
  popover: [0.22, 0.025, 260],
  primary: [0.58, 0.22, 264],
  secondary: [0.28, 0.025, 260],
  mutedForeground: [0.76, 0.02, 260],
  accent: [0.32, 0.04, 264],
  destructive: [0.68, 0.19, 25],
  moneyIn: [0.84, 0.14, 165],
  moneyOut: [0.76, 0.16, 32],
  stateLow: [0.86, 0.14, 90],
  stateFunded: [0.84, 0.14, 165],
};

for (const [label, set] of [
  ["LIGHT", LIGHT],
  ["DARK", DARK],
]) {
  console.log(`\n${label}`);
  for (const [name, [L, C, h]] of Object.entries(set)) {
    console.log(`  ${name.padEnd(18)} ${oklchToHex(L, C, h)}`);
  }
}
