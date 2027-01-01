/**
 * Declarative starter presets. A preset only populates jar_settings, creates sub-jars,
 * and seeds pot_plans — it adds no special fields, screens, or rules that other jars
 * cannot reach.
 */
import type { CarryRule, PlanningCadence } from "@/db/types";

export interface PresetSubJar {
  name: string;
  plannedCents: number;
  carryRule: CarryRule;
  fillPriority: number;
  countPending?: boolean;
  dueItemsEnabled?: boolean;
}

export interface JarPreset {
  id: string;
  name: string;
  description: string;
  planningEnabled: boolean;
  personRequired: boolean;
  periodLabel: string;
  cadence: PlanningCadence;
  suggestedCurrency?: string;
  suggestedTimezone?: string;
  subJars: PresetSubJar[];
}

export const JAR_PRESETS: readonly JarPreset[] = [
  {
    id: "biweekly-pay-pots",
    name: "Biweekly Pay Pots",
    description:
      "Split every two-week pay across pots (rent, car, insurance, bills, savings, card repayment) with carry-forward and card statement due dates.",
    planningEnabled: true,
    personRequired: false,
    periodLabel: "Pay",
    cadence: "fortnightly",
    suggestedCurrency: "CAD",
    suggestedTimezone: "America/Vancouver",
    subJars: [
      { name: "Rent", plannedCents: 0, carryRule: "add_on_top", fillPriority: 10 },
      { name: "Life insurance", plannedCents: 0, carryRule: "add_on_top", fillPriority: 20 },
      { name: "Car", plannedCents: 0, carryRule: "add_on_top", fillPriority: 30 },
      { name: "Bills", plannedCents: 0, carryRule: "add_on_top", fillPriority: 40 },
      { name: "Savings", plannedCents: 0, carryRule: "add_on_top", fillPriority: 50 },
      {
        name: "Credit-card repayment",
        plannedCents: 0,
        carryRule: "add_on_top",
        fillPriority: 90,
        countPending: true,
        dueItemsEnabled: true,
      },
    ],
  },
  {
    id: "cleaner-nanny",
    name: "Cleaner or Nanny Tab",
    description: "A simple shared jar for ongoing household help, tracking who put money in and who took it out.",
    planningEnabled: false,
    personRequired: true,
    periodLabel: "Period",
    cadence: "fortnightly",
    subJars: [],
  },
  {
    id: "family-allowance",
    name: "Family Allowance",
    description: "Weekly allowance split into Spend, Save, and Give pots with carry-forward rules.",
    planningEnabled: true,
    personRequired: true,
    periodLabel: "Allowance",
    cadence: "weekly",
    subJars: [
      { name: "Spend", plannedCents: 0, carryRule: "carry_none", fillPriority: 10 },
      { name: "Save", plannedCents: 0, carryRule: "add_on_top", fillPriority: 20 },
      { name: "Give", plannedCents: 0, carryRule: "add_on_top", fillPriority: 30 },
    ],
  },
  {
    id: "group-trip",
    name: "Group Trip",
    description: "Shared trip pool with sub-jars for lodging, food, transport, and activities.",
    planningEnabled: false,
    personRequired: true,
    periodLabel: "Trip",
    cadence: "irregular",
    subJars: [
      { name: "Lodging", plannedCents: 0, carryRule: "add_on_top", fillPriority: 10 },
      { name: "Food & Drinks", plannedCents: 0, carryRule: "add_on_top", fillPriority: 20 },
      { name: "Transport", plannedCents: 0, carryRule: "add_on_top", fillPriority: 30 },
      { name: "Activities", plannedCents: 0, carryRule: "add_on_top", fillPriority: 40 },
    ],
  },
  {
    id: "home-renovation",
    name: "Home Renovation",
    description: "Milestone-based renovation budget with sub-jars for materials, labor, permits, and contingency.",
    planningEnabled: true,
    personRequired: false,
    periodLabel: "Milestone",
    cadence: "irregular",
    subJars: [
      { name: "Materials", plannedCents: 0, carryRule: "add_on_top", fillPriority: 10 },
      { name: "Labor", plannedCents: 0, carryRule: "add_on_top", fillPriority: 20 },
      { name: "Permits", plannedCents: 0, carryRule: "add_on_top", fillPriority: 30 },
      { name: "Contingency", plannedCents: 0, carryRule: "add_on_top", fillPriority: 90 },
    ],
  },
];

export function getPresetById(id: string | null | undefined): JarPreset | undefined {
  if (!id) return undefined;
  return JAR_PRESETS.find((p) => p.id === id);
}
