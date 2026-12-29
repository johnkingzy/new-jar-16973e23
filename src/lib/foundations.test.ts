import { describe, expect, it } from "vitest";
import { suggestCurrencyFromLocale } from "./currencies";
import { DEFAULT_JAR_SETTINGS } from "./jar-settings.server";
import {
  SOFT_DELETE_RETENTION_DAYS,
  expiresAtISO,
  retentionCutoffISO,
} from "./soft-delete.server";

describe("Phase 1 foundations helpers", () => {
  it("keeps legacy defaults on jar_settings when no row exists", () => {
    expect(DEFAULT_JAR_SETTINGS).toEqual({
      planning_enabled: false,
      person_required: true,
      timezone: "UTC",
      period_label: "Period",
      preset_id: null,
    });
  });

  it("suggests currency from browser locale with USD fallback", () => {
    expect(suggestCurrencyFromLocale("en-CA")).toBe("CAD");
    expect(suggestCurrencyFromLocale("en-GB")).toBe("GBP");
    expect(suggestCurrencyFromLocale("fr-FR")).toBe("EUR");
    expect(suggestCurrencyFromLocale("en-NG")).toBe("NGN");
    expect(suggestCurrencyFromLocale("en-US")).toBe("USD");
    expect(suggestCurrencyFromLocale(undefined)).toBe("USD");
  });

  it("computes 30-day soft-delete retention cutoff and expiry", () => {
    expect(SOFT_DELETE_RETENTION_DAYS).toBe(30);
    const now = new Date("2026-12-31T00:00:00.000Z");
    expect(retentionCutoffISO(now)).toBe("2026-12-01T00:00:00.000Z");
    expect(expiresAtISO("2026-12-01T00:00:00.000Z")).toBe("2026-12-31T00:00:00.000Z");
  });
});
