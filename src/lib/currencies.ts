/** Currencies offered anywhere a jar is created. Shared so the homepage and the
 *  sub-jar dialog never drift apart. */
export const CURRENCIES = [
  { code: "USD", symbol: "$" },
  { code: "EUR", symbol: "€" },
  { code: "GBP", symbol: "£" },
  { code: "NGN", symbol: "₦" },
  { code: "CAD", symbol: "C$" },
  { code: "AUD", symbol: "A$" },
  { code: "JPY", symbol: "¥" },
  { code: "INR", symbol: "₹" },
];

const REGION_CURRENCY: Record<string, string> = {
  US: "USD",
  CA: "CAD",
  GB: "GBP",
  UK: "GBP",
  NG: "NGN",
  AU: "AUD",
  JP: "JPY",
  IN: "INR",
  DE: "EUR",
  FR: "EUR",
  ES: "EUR",
  IT: "EUR",
  NL: "EUR",
  IE: "EUR",
  PT: "EUR",
  BE: "EUR",
  AT: "EUR",
  FI: "EUR",
};

/** Suggests a currency code from a browser locale (e.g. "en-CA" -> "CAD"), falling back to USD. */
export function suggestCurrencyFromLocale(locale?: string): string {
  if (!locale) return "USD";
  const parts = locale.replace("_", "-").split("-");
  const region = parts.length >= 2 ? parts[parts.length - 1]?.toUpperCase() : undefined;
  if (region && REGION_CURRENCY[region]) return REGION_CURRENCY[region]!;
  return "USD";
}
