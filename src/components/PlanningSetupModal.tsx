import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { Button, Input, InputNumber, Modal, Select } from "antd";
import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import { useNotify } from "@/hooks/use-notify";
import { updatePotSettings } from "@/lib/pots.functions";
import { createFundingPeriod, upsertPotPlan } from "@/lib/planning.functions";
import { formatCurrency } from "@/lib/jar-format";
import { toMinorUnits } from "@/lib/jar-totals";
import type { CarryRule, PlanningCadence } from "@/db/types";

const CADENCE_OPTIONS: Array<{ value: PlanningCadence; label: string; hint: string }> = [
  { value: "fortnightly", label: "Every 2 weeks", hint: "Bi-weekly paycheques" },
  { value: "monthly", label: "Monthly", hint: "Once a month" },
  { value: "twice_monthly", label: "Twice a month", hint: "1st and 15th" },
  { value: "weekly", label: "Weekly", hint: "Every 7 days" },
  { value: "irregular", label: "Irregular", hint: "Freelance or variable timing" },
  { value: "custom", label: "Custom", hint: "Pick dates manually" },
];

const CARRY_OPTIONS: Array<{ value: CarryRule; label: string }> = [
  { value: "add_on_top", label: "Add on top" },
  { value: "refill_up_to", label: "Refill up to" },
  { value: "carry_none", label: "Start fresh" },
];

export interface PlanningSetupPot {
  id: string;
  name: string;
}

export function PlanningSetupModal({
  open,
  onClose,
  token,
  currencySymbol,
  defaultPeriodLabel,
  todayDate,
  pots,
}: {
  open: boolean;
  onClose: () => void;
  token: string;
  currencySymbol: string;
  defaultPeriodLabel: string;
  todayDate: string;
  pots: PlanningSetupPot[];
}) {
  const queryClient = useQueryClient();
  const notify = useNotify();
  const updateSettingsFn = useServerFn(updatePotSettings);
  const createPeriodFn = useServerFn(createFundingPeriod);
  const upsertPlanFn = useServerFn(upsertPotPlan);

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [cadence, setCadence] = useState<PlanningCadence>("fortnightly");
  const [periodLabel, setPeriodLabel] = useState(defaultPeriodLabel || "Pay");
  const [startDate, setStartDate] = useState(todayDate);
  const [expectedMajor, setExpectedMajor] = useState<number>(0);
  const [potAmounts, setPotAmounts] = useState<Record<string, number>>({});
  const [potCarryRules, setPotCarryRules] = useState<Record<string, CarryRule>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setStep(1);
    setPeriodLabel(defaultPeriodLabel || "Pay");
    setStartDate(todayDate);
  }, [open, defaultPeriodLabel, todayDate]);

  const totalPlannedCents = pots.reduce(
    (sum, p) => sum + toMinorUnits(potAmounts[p.id] ?? 0),
    0,
  );
  const expectedCents = toMinorUnits(expectedMajor || 0);

  const handleFinish = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const cleanLabel = periodLabel.trim() || "Period";
      await updateSettingsFn({
        data: {
          token,
          planningEnabled: true,
          periodLabel: cleanLabel,
        },
      });

      if (/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
        await createPeriodFn({
          data: {
            token,
            periodDate: startDate,
            expectedCents,
            cadence,
            label: cleanLabel,
            status: "planned",
          },
        });
      }

      for (let i = 0; i < pots.length; i++) {
        const pot = pots[i]!;
        const plannedCents = toMinorUnits(potAmounts[pot.id] ?? 0);
        const carryRule = potCarryRules[pot.id] ?? "add_on_top";
        if (plannedCents > 0 || carryRule !== "add_on_top") {
          await upsertPlanFn({
            data: {
              token,
              potId: pot.id,
              plannedCents,
              carryRule,
              fillPriority: (i + 1) * 10,
            },
          });
        }
      }

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["pot", token] }),
        queryClient.invalidateQueries({ queryKey: ["pot-planning", token] }),
        queryClient.invalidateQueries({ queryKey: ["pot-audit", token] }),
      ]);
      notify.ok("Pot planning is on");
      onClose();
    } catch (err) {
      notify.fail(err instanceof Error ? err.message : "Couldn't finish planning setup");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      title={null}
      footer={null}
      centered
      width={520}
      destroyOnHidden
    >
      <div className="space-y-5 pt-1">
        <div>
          <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
            <span>Step {step} of 3</span>
            <span>·</span>
            <span>
              {step === 1
                ? "Rhythm & label"
                : step === 2
                  ? "First funding period"
                  : "Planned amounts"}
            </span>
          </div>
          <h3 className="mt-1 mb-0 text-lg font-semibold tracking-tight text-foreground">
            {step === 1
              ? "How often does money come in?"
              : step === 2
                ? `Set your first ${periodLabel.trim() || "period"}`
                : "Plan how much goes to each pot"}
          </h3>
        </div>

        <div className="flex gap-1.5" aria-hidden="true">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className={`h-1.5 flex-1 rounded-full transition-colors ${
                n <= step ? "bg-emerald-500" : "bg-border"
              }`}
            />
          ))}
        </div>

        {step === 1 && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              {CADENCE_OPTIONS.map((opt) => {
                const active = cadence === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setCadence(opt.value)}
                    className={`rounded-xl border px-3.5 py-2.5 text-left transition-all ${
                      active
                        ? "border-emerald-500/60 bg-emerald-500/[0.08] text-foreground"
                        : "border-border bg-background text-muted-foreground hover:border-foreground/20 hover:text-foreground"
                    }`}
                  >
                    <div className="text-sm font-medium text-foreground">{opt.label}</div>
                    <div className="text-xs text-muted-foreground">{opt.hint}</div>
                  </button>
                );
              })}
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-foreground">
                Funding period label
              </label>
              <Input
                value={periodLabel}
                onChange={(e) => setPeriodLabel(e.target.value)}
                maxLength={40}
                placeholder="Pay, Period, Top-up…"
              />
              <p className="mt-1 mb-0 text-xs text-muted-foreground">
                Shown on your Plan tab (e.g. &ldquo;New Pay&rdquo; or &ldquo;New Period&rdquo;).
              </p>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-foreground">
                Start date
              </label>
              <Input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-foreground">
                Expected amount ({currencySymbol})
              </label>
              <InputNumber
                className="w-full"
                min={0}
                step={50}
                precision={2}
                prefix={currencySymbol}
                value={expectedMajor}
                onChange={(val) => setExpectedMajor(Number(val ?? 0))}
              />
              <p className="mt-1 mb-0 text-xs text-muted-foreground">
                You can leave this at 0 or update the actual amount whenever money lands.
              </p>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-3">
            <div className="max-h-[280px] space-y-2.5 overflow-y-auto pr-1">
              {pots.map((pot) => (
                <div
                  key={pot.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-secondary/40 p-3"
                >
                  <div className="min-w-[120px] flex-1 truncate text-sm font-medium text-foreground">
                    {pot.name}
                  </div>
                  <div className="flex items-center gap-2">
                    <InputNumber
                      size="small"
                      min={0}
                      precision={2}
                      prefix={currencySymbol}
                      style={{ width: 115 }}
                      value={potAmounts[pot.id] ?? 0}
                      onChange={(val) =>
                        setPotAmounts((prev) => ({ ...prev, [pot.id]: Number(val ?? 0) }))
                      }
                    />
                    <Select
                      size="small"
                      style={{ width: 120 }}
                      value={potCarryRules[pot.id] ?? "add_on_top"}
                      options={CARRY_OPTIONS}
                      onChange={(val: CarryRule) =>
                        setPotCarryRules((prev) => ({ ...prev, [pot.id]: val }))
                      }
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between rounded-xl border border-border bg-card px-3.5 py-2.5 text-xs">
              <span className="text-muted-foreground">
                Planned total:{" "}
                <strong className="font-mono text-foreground">
                  {formatCurrency(currencySymbol, totalPlannedCents)}
                </strong>
              </span>
              {expectedCents > 0 && (
                <span className="text-muted-foreground">
                  Expected:{" "}
                  <strong className="font-mono text-foreground">
                    {formatCurrency(currencySymbol, expectedCents)}
                  </strong>
                </span>
              )}
            </div>
          </div>
        )}

        <div className="flex items-center justify-between border-t border-border pt-4">
          {step > 1 ? (
            <Button
              icon={<ArrowLeft size={14} />}
              onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
              disabled={saving}
            >
              Back
            </Button>
          ) : (
            <Button onClick={onClose} disabled={saving}>
              Cancel
            </Button>
          )}

          {step < 3 ? (
            <Button
              type="primary"
              onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
              disabled={step === 2 && !/^\d{4}-\d{2}-\d{2}$/.test(startDate)}
            >
              <span className="inline-flex items-center gap-1.5">
                Next <ArrowRight size={14} />
              </span>
            </Button>
          ) : (
            <Button
              type="primary"
              loading={saving}
              onClick={() => void handleFinish()}
              icon={<Check size={14} />}
            >
              Turn on planning
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}
