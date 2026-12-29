import { getDb } from "./cf-env.server";
import { fromBool, mapJarSettings, type RawRow } from "@/db/mappers";
import { isValidTimeZone } from "./jar-format";
import type { JarSettings } from "./pot-types";
import { buildAuditStatement, type AuditActorInfo } from "./audit.server";

export const DEFAULT_JAR_SETTINGS: JarSettings = {
  planning_enabled: false,
  person_required: true,
  timezone: "UTC",
  period_label: "Period",
  preset_id: null,
};

export async function getJarSettings(rootPotId: string): Promise<JarSettings> {
  const db = await getDb();
  const row = await db
    .prepare(`SELECT * FROM jar_settings WHERE root_pot_id = ? LIMIT 1`)
    .bind(rootPotId)
    .first<RawRow>();

  if (!row) return { ...DEFAULT_JAR_SETTINGS };
  const mapped = mapJarSettings(row);
  return {
    planning_enabled: mapped.planning_enabled,
    person_required: mapped.person_required,
    timezone: isValidTimeZone(mapped.timezone) ? mapped.timezone : "UTC",
    period_label: mapped.period_label,
    preset_id: mapped.preset_id,
  };
}

export type JarSettingsPatch = {
  planning_enabled?: boolean | undefined;
  person_required?: boolean | undefined;
  timezone?: string | undefined;
  period_label?: string | undefined;
  preset_id?: string | null | undefined;
};

export async function upsertJarSettings(
  rootPotId: string,
  patch: JarSettingsPatch,
  audit?: AuditActorInfo,
): Promise<JarSettings> {
  if (patch.timezone !== undefined && !isValidTimeZone(patch.timezone)) {
    throw new Error(`Invalid time zone: ${patch.timezone}`);
  }

  const before = await getJarSettings(rootPotId);
  const next: JarSettings = {
    planning_enabled: patch.planning_enabled ?? before.planning_enabled,
    person_required: patch.person_required ?? before.person_required,
    timezone: patch.timezone ?? before.timezone,
    period_label: patch.period_label ?? before.period_label,
    preset_id: patch.preset_id === undefined ? before.preset_id : patch.preset_id,
  };

  const db = await getDb();
  const upsertStmt = db
    .prepare(
      `INSERT INTO jar_settings (root_pot_id, planning_enabled, person_required, timezone, period_label, preset_id, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
       ON CONFLICT(root_pot_id) DO UPDATE SET
         planning_enabled = excluded.planning_enabled,
         person_required = excluded.person_required,
         timezone = excluded.timezone,
         period_label = excluded.period_label,
         preset_id = excluded.preset_id,
         updated_at = excluded.updated_at`,
    )
    .bind(
      rootPotId,
      fromBool(next.planning_enabled),
      fromBool(next.person_required),
      next.timezone,
      next.period_label,
      next.preset_id,
    );

  if (audit) {
    await db.batch([
      upsertStmt,
      buildAuditStatement(db, {
        rootPotId,
        actor: audit.actor,
        source: audit.source,
        action: "update",
        entity: "jar_settings",
        entityId: rootPotId,
        before,
        after: next,
      }),
    ]);
  } else {
    await upsertStmt.run();
  }

  return next;
}
