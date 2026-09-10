/**
 * Flag, allowlist, and percent rollout. Pure so it can be tested without
 * importing pots.server or the Start request helper.
 *
 * Rollback for everyone: JAR_BRAIN_ENABLED=false. Per-jar kill, after a
 * jar_brains row exists: UPDATE jar_brains SET disabled_at = now().
 * A pot that never opened the pet has no row; drop it from the allowlist
 * or wait for the hash to exclude it.
 */

function allowlist(): Set<string> {
  const raw = process.env["JAR_BRAIN_POT_ALLOWLIST"] ?? "";
  return new Set(
    raw
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean),
  );
}

function rolloutPct(): number {
  const n = Number(process.env["JAR_BRAIN_ROLLOUT_PCT"] ?? "10");
  if (!Number.isFinite(n)) return 0;
  return Math.min(100, Math.max(0, Math.trunc(n)));
}

/** Stable 0–99 bucket from a UUID. Not crypto, just rollout. */
export function potRolloutBucket(potId: string): number {
  const hex = potId.replace(/-/g, "").slice(0, 8);
  const parsed = Number.parseInt(hex, 16);
  if (!Number.isFinite(parsed)) return 0;
  return parsed % 100;
}

/**
 * Env + allowlist + percent. Does not look at `disabled_at` (that only applies
 * once a `jar_brains` row exists). Missing JAR_BRAIN_ROLLOUT_PCT is 10 (PR 9).
 * Set it to 0 for allowlist-only. The master switch still has to be true.
 */
export function brainEnabledFor(potId: string): boolean {
  if (process.env["JAR_BRAIN_ENABLED"] !== "true") return false;
  if (allowlist().has(potId)) return true;
  return potRolloutBucket(potId) < rolloutPct();
}
