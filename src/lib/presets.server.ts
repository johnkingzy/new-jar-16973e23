import type { D1PreparedStatement } from "@cloudflare/workers-types";
import { getDb } from "./cf-env.server";
import { fromBool } from "@/db/mappers";
import { buildAuditStatement, resolveAuditActor } from "./audit.server";
import { getJarSettings } from "./jar-settings.server";
import { loadSubtree, resolveLink } from "./pot-scope.server";
import { getPresetById } from "./presets";

/**
 * Applies a starter preset to a jar: updates jar_settings and creates any missing
 * sub-jars + pot_plans. Never deletes existing entries, sub-jars, or people.
 */
export async function applyPresetToJar(
  linkToken: string,
  presetId: string,
  options?: { overrideTimezone?: boolean | undefined },
): Promise<{ ok: true; createdSubJars: string[] }> {
  const preset = getPresetById(presetId);
  if (!preset) throw new Error(`Unknown preset: ${presetId}`);

  const resolved = await resolveLink(linkToken);
  if (!resolved) throw new Error("Invalid or revoked link");
  if (resolved.link.role !== "owner") throw new Error("Only owners can apply a preset");

  const db = await getDb();
  const [beforeSettings, tree] = await Promise.all([
    getJarSettings(resolved.pot.id),
    loadSubtree(resolved.pot.id),
  ]);

  const existingDirectChildByName = new Map(
    tree
      .filter((p) => p.parent_pot_id === resolved.pot.id)
      .map((p) => [p.name.trim().toLowerCase(), p.id]),
  );

  const nextTimezone =
    options?.overrideTimezone && preset.suggestedTimezone
      ? preset.suggestedTimezone
      : beforeSettings.timezone;

  const audit = await resolveAuditActor(resolved.link.id);
  const stmts: D1PreparedStatement[] = [
    db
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
        resolved.pot.id,
        fromBool(preset.planningEnabled),
        fromBool(preset.personRequired),
        nextTimezone,
        preset.periodLabel,
        preset.id,
      ),
  ];

  const createdSubJars: string[] = [];

  for (const sub of preset.subJars) {
    const existingId = existingDirectChildByName.get(sub.name.trim().toLowerCase());
    const potId = existingId ?? crypto.randomUUID();
    if (!existingId) {
      createdSubJars.push(sub.name);
      stmts.push(
        db
          .prepare(
            `INSERT INTO pots (id, name, currency, currency_symbol, owner_user_id, parent_pot_id)
             VALUES (?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            potId,
            sub.name,
            resolved.pot.currency,
            resolved.pot.currency_symbol,
            resolved.ownerUserId,
            resolved.pot.id,
          ),
      );
    }

    if (preset.planningEnabled) {
      stmts.push(
        db
          .prepare(
            `INSERT INTO pot_plans (
               pot_id, planned_cents, carry_rule, carry_cap_cents,
               fill_priority, count_pending, due_items_enabled, updated_at
             )
             VALUES (?, ?, ?, NULL, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
             ON CONFLICT(pot_id) DO NOTHING`,
          )
          .bind(
            potId,
            sub.plannedCents,
            sub.carryRule,
            sub.fillPriority,
            fromBool(sub.countPending ?? true),
            fromBool(sub.dueItemsEnabled ?? false),
          ),
      );
    }
  }

  stmts.push(
    buildAuditStatement(db, {
      rootPotId: resolved.pot.id,
      actor: audit.actor,
      source: audit.source,
      action: "update",
      entity: "preset",
      entityId: preset.id,
      before: beforeSettings,
      after: {
        preset_id: preset.id,
        planning_enabled: preset.planningEnabled,
        person_required: preset.personRequired,
        period_label: preset.periodLabel,
        timezone: nextTimezone,
        created_sub_jars: createdSubJars,
      },
    }),
  );

  await db.batch(stmts);
  return { ok: true, createdSubJars };
}
