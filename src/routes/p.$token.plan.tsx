import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Alert, Button, DatePicker, Form, Input, InputNumber, Modal, Select, Switch, Tag } from "antd";
import dayjs from "dayjs";
import { ArrowLeftRight, CalendarClock, CheckCircle2, ListChecks, Plus, RotateCcw, Scissors } from "lucide-react";
import { useJarSection } from "@/hooks/use-pot-data";
import { useNotify } from "@/hooks/use-notify";
import { usePotMutations } from "@/hooks/use-pot-mutations";
import { formatCurrency } from "@/lib/jar-format";
import { toMinorUnits } from "@/lib/jar-totals";
import {
  closeFundingPeriod,
  createFundingPeriod,
  deleteDueItem,
  fillPeriodFromPlans,
  getPlanningData,
  recordBorrow,
  recordCut,
  recordRestore,
  upsertDueItem,
  upsertPotPlan,
} from "@/lib/planning.functions";
import type { CarryRule, DueItemKind, PlanningCadence, PotAdjustmentRow } from "@/db/types";
import type { PotPlanViewRow } from "@/lib/planning.server";
import { getPresetById } from "@/lib/presets";

export const Route = createFileRoute("/p/$token/plan")({
  component: PlanPage,
});

const CADENCE_OPTIONS: Array<{ label: string; value: PlanningCadence }> = [
  { label: "Weekly", value: "weekly" },
  { label: "Every two weeks (fortnightly)", value: "fortnightly" },
  { label: "Twice a month", value: "twice_monthly" },
  { label: "Monthly", value: "monthly" },
  { label: "Custom dates", value: "custom" },
  { label: "Irregular top-ups", value: "irregular" },
];

const CARRY_OPTIONS: Array<{ label: string; value: CarryRule }> = [
  { label: "Add on top (carry leftover)", value: "add_on_top" },
  { label: "Carry none (reset each period)", value: "carry_none" },
  { label: "Refill up to target", value: "refill_up_to" },
];

function PlanPage() {
  const { data, token, scopeId } = useJarSection();
  const queryClient = useQueryClient();
  const notify = useNotify();
  const [selectedPeriodId, setSelectedPeriodId] = useState<string | undefined>(undefined);
  const [newPeriodOpen, setNewPeriodOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<PotPlanViewRow | null>(null);
  const [cutModalOpen, setCutModalOpen] = useState(false);
  const [borrowModalOpen, setBorrowModalOpen] = useState(false);
  const [dueModalOpen, setDueModalOpen] = useState(false);
  const [restoringBorrow, setRestoringBorrow] = useState<PotAdjustmentRow | null>(null);
  const [periodForm] = Form.useForm();
  const [planForm] = Form.useForm();
  const [cutForm] = Form.useForm();
  const [borrowForm] = Form.useForm();
  const [restoreForm] = Form.useForm();
  const [dueForm] = Form.useForm();

  const getPlanningFn = useServerFn(getPlanningData);
  const createPeriodFn = useServerFn(createFundingPeriod);
  const upsertPlanFn = useServerFn(upsertPotPlan);
  const fillFromPlansFn = useServerFn(fillPeriodFromPlans);
  const closePeriodFn = useServerFn(closeFundingPeriod);
  const recordCutFn = useServerFn(recordCut);
  const recordBorrowFn = useServerFn(recordBorrow);
  const recordRestoreFn = useServerFn(recordRestore);
  const upsertDueItemFn = useServerFn(upsertDueItem);
  const deleteDueItemFn = useServerFn(deleteDueItem);

  const mutations = usePotMutations(token, scopeId, {
    onEntryCreated: () => undefined,
    onEntryUpdated: () => undefined,
    onPersonSaved: () => undefined,
  });

  const planningQuery = useQuery({
    queryKey: ["pot-planning", token, selectedPeriodId ?? "latest"],
    queryFn: () => getPlanningFn({ data: { token, periodId: selectedPeriodId } }),
    enabled: Boolean(data && data.settings.planning_enabled),
  });

  const invalidatePlan = () => {
    void queryClient.invalidateQueries({ queryKey: ["pot-planning", token] });
    void queryClient.invalidateQueries({ queryKey: ["pot", token] });
  };

  const createPeriodMutation = useMutation({
    mutationFn: (values: {
      periodDate: dayjs.Dayjs;
      expectedMajor: number;
      actualMajor?: number | null;
      cadence: PlanningCadence;
      label?: string;
    }) =>
      createPeriodFn({
        data: {
          token,
          periodDate: values.periodDate.format("YYYY-MM-DD"),
          expectedCents: toMinorUnits(values.expectedMajor),
          actualCents: values.actualMajor != null ? toMinorUnits(values.actualMajor) : null,
          cadence: values.cadence,
          label: values.label?.trim() || null,
        },
      }),
    onSuccess: (created) => {
      setSelectedPeriodId(created.id);
      setNewPeriodOpen(false);
      periodForm.resetFields();
      invalidatePlan();
      notify.ok("Funding period added");
    },
    onError: (err: Error) => notify.fail(err.message),
  });

  const upsertPlanMutation = useMutation({
    mutationFn: (values: {
      potId: string;
      plannedMajor: number;
      carryRule: CarryRule;
      carryCapMajor?: number | null;
      fillPriority: number;
      countPending?: boolean;
    }) =>
      upsertPlanFn({
        data: {
          token,
          potId: values.potId,
          plannedCents: toMinorUnits(values.plannedMajor),
          carryRule: values.carryRule,
          carryCapCents: values.carryCapMajor != null ? toMinorUnits(values.carryCapMajor) : null,
          fillPriority: values.fillPriority,
          countPending: values.countPending ?? true,
        },
      }),
    onSuccess: () => {
      setEditingRow(null);
      invalidatePlan();
      notify.ok("Pot plan saved");
    },
    onError: (err: Error) => notify.fail(err.message),
  });

  const fillMutation = useMutation({
    mutationFn: (periodId: string) => fillFromPlansFn({ data: { token, periodId } }),
    onSuccess: (res) => {
      invalidatePlan();
      notify.ok(
        res.shortfallCents > 0
          ? "Filled in priority order. A shortfall remains."
          : "Filled pots from plan",
      );
    },
    onError: (err: Error) => notify.fail(err.message),
  });

  const closeMutation = useMutation({
    mutationFn: (input: { periodId: string; openNext: boolean }) =>
      closePeriodFn({ data: { token, periodId: input.periodId, openNext: input.openNext } }),
    onSuccess: (res) => {
      if (res.nextPeriodId) setSelectedPeriodId(res.nextPeriodId);
      invalidatePlan();
      notify.ok(
        res.nextPeriodId ? "Period closed and leftovers carried forward" : "Period closed",
      );
    },
    onError: (err: Error) => notify.fail(err.message),
  });

  const cutMutation = useMutation({
    mutationFn: (values: { potId: string; newAllocatedMajor: number; reason?: string }) => {
      if (!activePeriod) throw new Error("No active period");
      return recordCutFn({
        data: {
          token,
          periodId: activePeriod.id,
          potId: values.potId,
          newAllocatedCents: toMinorUnits(values.newAllocatedMajor),
          reason: values.reason?.trim() || null,
        },
      });
    },
    onSuccess: () => {
      setCutModalOpen(false);
      cutForm.resetFields();
      invalidatePlan();
      notify.ok("Pot amount lowered");
    },
    onError: (err: Error) => notify.fail(err.message),
  });

  const borrowMutation = useMutation({
    mutationFn: (values: {
      fromPotId: string;
      toPotId: string;
      amountMajor: number;
      restoreBy?: dayjs.Dayjs | null;
      reason?: string;
    }) => {
      if (!activePeriod || activePeriod.status === "closed") {
        throw new Error("Select an open funding period to record a borrow");
      }
      return recordBorrowFn({
        data: {
          token,
          periodId: activePeriod.id,
          fromPotId: values.fromPotId,
          toPotId: values.toPotId,
          amountCents: toMinorUnits(values.amountMajor),
          restoreBy: values.restoreBy ? values.restoreBy.format("YYYY-MM-DD") : null,
          reason: values.reason?.trim() || null,
        },
      });
    },
    onSuccess: () => {
      setBorrowModalOpen(false);
      borrowForm.resetFields();
      invalidatePlan();
      notify.ok("Money moved");
    },
    onError: (err: Error) => notify.fail(err.message),
  });

  const restoreMutation = useMutation({
    mutationFn: (values: { borrowAdjustmentId: string; fromPotId?: string; reason?: string }) => {
      const targetPeriod =
        (activePeriod && activePeriod.status !== "closed" ? activePeriod : null) ??
        planData?.periods.find((p) => p.status !== "closed") ??
        null;
      if (!targetPeriod) throw new Error("Open a funding period before restoring a borrow");
      return recordRestoreFn({
        data: {
          token,
          borrowAdjustmentId: values.borrowAdjustmentId,
          periodId: targetPeriod.id,
          fromPotId: values.fromPotId,
          reason: values.reason?.trim() || null,
        },
      });
    },
    onSuccess: () => {
      setRestoringBorrow(null);
      restoreForm.resetFields();
      invalidatePlan();
      notify.ok("Borrow restored");
    },
    onError: (err: Error) => notify.fail(err.message),
  });

  const upsertDueMutation = useMutation({
    mutationFn: (values: {
      id?: string;
      potId: string;
      kind: DueItemKind;
      label: string;
      closeDate?: dayjs.Dayjs | null;
      dueDate: dayjs.Dayjs;
      dueMajor: number;
      paidMajor?: number;
    }) =>
      upsertDueItemFn({
        data: {
          token,
          id: values.id,
          potId: values.potId,
          kind: values.kind,
          label: values.label.trim(),
          closeDate: values.closeDate ? values.closeDate.format("YYYY-MM-DD") : null,
          dueDate: values.dueDate.format("YYYY-MM-DD"),
          dueCents: toMinorUnits(values.dueMajor),
          paidCents: values.paidMajor != null ? toMinorUnits(values.paidMajor) : 0,
        },
      }),
    onSuccess: () => {
      setDueModalOpen(false);
      dueForm.resetFields();
      invalidatePlan();
      notify.ok("Due item saved");
    },
    onError: (err: Error) => notify.fail(err.message),
  });

  const deleteDueMutation = useMutation({
    mutationFn: (dueItemId: string) => deleteDueItemFn({ data: { token, dueItemId } }),
    onSuccess: () => {
      invalidatePlan();
      notify.ok("Due item removed");
    },
    onError: (err: Error) => notify.fail(err.message),
  });

  if (!data) return null;

  const isOwner = data.permission === "owner";
  const canPlanWrite = isOwner || data.permission === "editor";
  const symbol = data.pot.currency_symbol;
  const planData = planningQuery.data;

  if (!data.settings.planning_enabled) {
    return (
      <div className="space-y-4 rounded-lg border border-border bg-card p-5">
        <h2 className="text-lg font-semibold">Planning is off for this jar</h2>
        <p className="text-sm text-muted-foreground">
          Turn planning on to split incoming money across pots by period, track planned vs. actual
          amounts, and carry leftovers forward.
        </p>
        {isOwner && (
          <Button
            type="primary"
            size="large"
            loading={mutations.updateSettings.isPending}
            onClick={() => mutations.updateSettings.mutate({ planningEnabled: true })}
          >
            Turn planning on
          </Button>
        )}
      </div>
    );
  }

  const activePeriod = planData?.activePeriod ?? null;
  const summary = planData?.summary ?? null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">{planData?.periodLabel ?? "Period"} plan</h2>
          <p className="text-xs text-muted-foreground">
            {planData?.timezone ?? data.settings.timezone} · Today {planData?.today ?? data.today}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {planData && planData.periods.length > 0 && (
            <Select
              value={activePeriod?.id}
              style={{ minWidth: 170 }}
              onChange={(id) => setSelectedPeriodId(id)}
              options={planData.periods.map((p) => ({
                value: p.id,
                label: `${p.label || p.period_date} (${p.status})`,
              }))}
            />
          )}
          {canPlanWrite && (
            <Button icon={<Plus size={15} />} onClick={() => setNewPeriodOpen(true)}>
              New {planData?.periodLabel?.toLowerCase() ?? "period"}
            </Button>
          )}
        </div>
      </div>

      {summary && activePeriod && (
        <div
          className="grid grid-cols-2 gap-3 rounded-lg border border-border bg-card p-4 sm:grid-cols-4"
          style={{ background: "var(--color-secondary)" }}
        >
          <div>
            <div className="text-xs text-muted-foreground">Available</div>
            <div className="text-base font-bold number-tabular">
              {formatCurrency(symbol, summary.availableCents)}
            </div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">Planned</div>
            <div className="text-base font-bold number-tabular">
              {formatCurrency(symbol, summary.totalPlannedCents)}
            </div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">Allocated</div>
            <div className="text-base font-bold number-tabular">
              {formatCurrency(symbol, summary.totalAllocatedCents)}
            </div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">
              {summary.shortfallCents > 0
                ? "Shortfall"
                : summary.leftoverCents < 0
                  ? "Over-allocated"
                  : "Leftover"}
            </div>
            <div className="text-base font-bold number-tabular">
              {summary.shortfallCents > 0
                ? `−${formatCurrency(symbol, summary.shortfallCents)}`
                : `${summary.leftoverCents < 0 ? "−" : ""}${formatCurrency(symbol, summary.leftoverCents)}`}
            </div>
          </div>
        </div>
      )}

      {activePeriod && activePeriod.status !== "closed" && canPlanWrite && (
        <div className="flex flex-wrap gap-2">
          <Button
            type="primary"
            icon={<ListChecks size={15} />}
            loading={fillMutation.isPending}
            onClick={() => fillMutation.mutate(activePeriod.id)}
          >
            Fill from plans
          </Button>
          {(planData?.rows.length ?? 0) >= 2 && (
            <Button icon={<ArrowLeftRight size={15} />} onClick={() => setBorrowModalOpen(true)}>
              Borrow between pots
            </Button>
          )}
          <Button icon={<CalendarClock size={15} />} onClick={() => setDueModalOpen(true)}>
            Add due item
          </Button>
          {isOwner && (
            <Button
              icon={<CheckCircle2 size={15} />}
              loading={closeMutation.isPending}
              onClick={() =>
                closeMutation.mutate({
                  periodId: activePeriod.id,
                  openNext:
                    activePeriod.cadence !== "custom" && activePeriod.cadence !== "irregular",
                })
              }
            >
              {activePeriod.cadence === "custom" || activePeriod.cadence === "irregular"
                ? "Close period"
                : "Close & carry forward"}
            </Button>
          )}
        </div>
      )}

      {planData && planData.uncoveredShortfallCents > 0 && activePeriod && (
        <Alert
          type="warning"
          showIcon
          message={`Shortfall of ${formatCurrency(symbol, planData.uncoveredShortfallCents)}`}
          description={
            <div className="space-y-2">
              {planData && planData.shortfallSuggestions.length > 0 && (
                <div className="text-xs">
                  Suggestion, by fill priority. Nothing is applied until you lower a pot:{" "}
                  {planData.shortfallSuggestions
                    .map(
                      (s) =>
                        `lower ${s.potName} by ${formatCurrency(symbol, s.suggestedCutCents)} (to ${formatCurrency(symbol, s.afterCutCents)})`,
                    )
                    .join(", ")}
                  .
                </div>
              )}
              {canPlanWrite && activePeriod.status !== "closed" && (
                <Button
                  size="small"
                  icon={<Scissors size={14} />}
                  onClick={() => {
                    const top = planData?.shortfallSuggestions[0];
                    cutForm.setFieldsValue({
                      potId: top?.potId ?? planData?.rows[0]?.potId,
                      newAllocatedMajor: top ? top.afterCutCents / 100 : 0,
                      reason: "Shortfall cut",
                    });
                    setCutModalOpen(true);
                  }}
                >
                  Cover shortfall
                </Button>
              )}
            </div>
          }
        />
      )}

      {planData && planData.openBorrows.length > 0 && (
        <div className="space-y-2 rounded-lg border border-border bg-card p-4">
          <div className="text-sm font-semibold">Open borrows</div>
          {planData.openBorrows.map((borrow) => {
            const fromName =
              planData.rows.find((r) => r.potId === borrow.from_pot_id)?.potName ?? "Pot";
            const toName =
              planData.rows.find((r) => r.potId === borrow.to_pot_id)?.potName ?? "Pot";
            return (
              <div
                key={borrow.id}
                className="flex flex-wrap items-center justify-between gap-2 text-sm"
              >
                <div>
                  <span className="font-medium number-tabular">
                    {formatCurrency(symbol, borrow.amount_cents)}
                  </span>{" "}
                  from <strong>{fromName}</strong> → <strong>{toName}</strong>
                  {borrow.restore_by && (
                    <span className="ml-2 text-xs text-muted-foreground">
                      Restore by {borrow.restore_by}
                    </span>
                  )}
                </div>
                {canPlanWrite && (
                  <Button
                    size="small"
                    icon={<RotateCcw size={13} />}
                    disabled={!planData.periods.some((p) => p.status !== "closed")}
                    onClick={() => {
                      setRestoringBorrow(borrow);
                      restoreForm.setFieldsValue({
                        fromPotId: borrow.to_pot_id ?? undefined,
                        reason: "Restored borrow",
                      });
                    }}
                  >
                    Restore
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {!activePeriod ? (
        <p className="jar-empty">
          No {planData?.periodLabel?.toLowerCase() ?? "period"} yet. Create one to start planning
          allocations across your pots.
        </p>
      ) : (
        <div className="space-y-2">
          {planData?.rows.map((row) => (
            <div
              key={row.potId}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-3"
              style={{ background: "var(--color-secondary)" }}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-semibold">{row.potName}</span>
                  <Tag
                    color={
                      row.status === "overspent"
                        ? "red"
                        : row.status === "under_plan"
                          ? "orange"
                          : "green"
                    }
                  >
                    {row.status === "overspent"
                      ? "Overspent"
                      : row.status === "under_plan"
                        ? "Under plan"
                        : "On plan"}
                  </Tag>
                </div>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground number-tabular">
                  <span>Plan {formatCurrency(symbol, row.plannedCents)}</span>
                  <span>
                    Carried {row.carriedInCents < 0 ? "−" : ""}
                    {formatCurrency(symbol, row.carriedInCents)}
                  </span>
                  <span>Allocated {formatCurrency(symbol, row.allocatedCents)}</span>
                  <span>Spent {formatCurrency(symbol, row.spentPostedCents)}</span>
                  {row.spentPendingCents > 0 && (
                    <span>Pending {formatCurrency(symbol, row.spentPendingCents)}</span>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-3">
                <div className="text-right">
                  <div className="text-xs text-muted-foreground">Left</div>
                  <div className="font-bold number-tabular">
                    {row.leftCents < 0 ? "−" : ""}
                    {formatCurrency(symbol, row.leftCents)}
                  </div>
                </div>
                {isOwner && (
                  <Button
                    size="small"
                    onClick={() => {
                      setEditingRow(row);
                      planForm.setFieldsValue({
                        plannedMajor: (row.plan?.planned_cents ?? row.plannedCents) / 100,
                        carryRule: row.plan?.carry_rule ?? "add_on_top",
                        carryCapMajor:
                          row.plan?.carry_cap_cents != null ? row.plan.carry_cap_cents / 100 : null,
                        fillPriority: row.plan?.fill_priority ?? 100,
                        countPending: row.plan?.count_pending ?? true,
                      });
                    }}
                  >
                    Edit plan
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {planData && planData.dueItems.length > 0 && (
        <div className="space-y-2 rounded-lg border border-border bg-card p-4">
          <div className="text-sm font-semibold">Due items & spending room</div>
          {planData.dueItems.map((item) => (
            <div
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-2 text-sm first:border-t-0 first:pt-0"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold">{item.label}</span>
                  <Tag
                    color={
                      item.effectiveStatus === "paid"
                        ? "green"
                        : item.effectiveStatus === "overdue"
                          ? "red"
                          : "blue"
                    }
                  >
                    {item.effectiveStatus}
                  </Tag>
                  <span className="text-xs text-muted-foreground">
                    {item.potName} · Due {item.due_date}
                  </span>
                </div>
                <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted-foreground number-tabular">
                  <span>Due {formatCurrency(symbol, item.due_cents)}</span>
                  <span>Paid {formatCurrency(symbol, item.paid_cents)}</span>
                  {item.gapCents > 0 && <span>Gap {formatCurrency(symbol, item.gapCents)}</span>}
                  <span>
                    Room {item.spendingRoom.beforePendingCents < 0 ? "−" : ""}
                    {formatCurrency(symbol, item.spendingRoom.beforePendingCents)}
                    {item.spendingRoom.pendingSpendCents > 0
                      ? ` (${item.spendingRoom.afterPendingCents < 0 ? "−" : ""}${formatCurrency(symbol, item.spendingRoom.afterPendingCents)} after pending)`
                      : ""}
                  </span>
                </div>
              </div>
              {canPlanWrite && (
                <div className="flex items-center gap-1.5">
                  {item.effectiveStatus !== "paid" && (
                    <Button
                      size="small"
                      onClick={() =>
                        upsertDueMutation.mutate({
                          id: item.id,
                          potId: item.pot_id,
                          kind: item.kind,
                          label: item.label,
                          closeDate: item.close_date ? dayjs(item.close_date) : null,
                          dueDate: dayjs(item.due_date),
                          dueMajor: item.due_cents / 100,
                          paidMajor: item.due_cents / 100,
                        })
                      }
                    >
                      Mark paid
                    </Button>
                  )}
                  <Button
                    size="small"
                    danger
                    onClick={() => deleteDueMutation.mutate(item.id)}
                  >
                    Remove
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <Modal
        open={newPeriodOpen}
        onCancel={() => setNewPeriodOpen(false)}
        title={`New ${planData?.periodLabel?.toLowerCase() ?? "funding period"}`}
        footer={null}
        centered
        destroyOnHidden
      >
        <Form
          form={periodForm}
          layout="vertical"
          requiredMark={false}
          initialValues={{
            periodDate: dayjs(planData?.today ?? data.today),
            cadence: (getPresetById(data.settings.preset_id)?.cadence ?? "fortnightly") as PlanningCadence,
            expectedMajor: 0,
          }}
          onFinish={(values) => createPeriodMutation.mutate(values)}
        >
          <Form.Item name="periodDate" label="Date" rules={[{ required: true }]}>
            <DatePicker format="YYYY-MM-DD" style={{ width: "100%" }} allowClear={false} />
          </Form.Item>
          <Form.Item name="cadence" label="How often" rules={[{ required: true }]}>
            <Select options={CADENCE_OPTIONS} />
          </Form.Item>
          <Form.Item name="expectedMajor" label="Expected amount" rules={[{ required: true }]}>
            <InputNumber min={0} precision={2} prefix={symbol} style={{ width: "100%" }} />
          </Form.Item>
          <Form.Item name="actualMajor" label="Actual amount received (optional)">
            <InputNumber min={0} precision={2} prefix={symbol} style={{ width: "100%" }} />
          </Form.Item>
          <Form.Item name="label" label="Label (optional)">
            <Input maxLength={60} placeholder="e.g. 25 Dec pay" />
          </Form.Item>
          <Button type="primary" htmlType="submit" block loading={createPeriodMutation.isPending}>
            Create
          </Button>
        </Form>
      </Modal>

      <Modal
        open={editingRow !== null}
        onCancel={() => setEditingRow(null)}
        title={editingRow ? `Plan for ${editingRow.potName}` : "Edit pot plan"}
        footer={null}
        centered
        destroyOnHidden
      >
        <Form
          form={planForm}
          layout="vertical"
          requiredMark={false}
          onFinish={(values) => {
            if (!editingRow) return;
            upsertPlanMutation.mutate({ potId: editingRow.potId, ...values });
          }}
        >
          <Form.Item name="plannedMajor" label="Planned per period" rules={[{ required: true }]}>
            <InputNumber min={0} precision={2} prefix={symbol} style={{ width: "100%" }} />
          </Form.Item>
          <Form.Item name="carryRule" label="Carry-forward rule" rules={[{ required: true }]}>
            <Select options={CARRY_OPTIONS} />
          </Form.Item>
          <Form.Item
            name="carryCapMajor"
            label="Carry cap (optional)"
            extra="Leftover above this amount does not carry into the next period."
          >
            <InputNumber min={0} precision={2} prefix={symbol} style={{ width: "100%" }} />
          </Form.Item>
          <Form.Item
            name="fillPriority"
            label="Fill priority (lower fills first)"
            rules={[{ required: true }]}
          >
            <InputNumber min={0} max={10000} style={{ width: "100%" }} />
          </Form.Item>
          <Form.Item name="countPending" valuePropName="checked" label="Count pending charges against pot left">
            <Switch />
          </Form.Item>
          <Button type="primary" htmlType="submit" block loading={upsertPlanMutation.isPending}>
            Save plan
          </Button>
        </Form>
      </Modal>

      <Modal
        open={cutModalOpen}
        onCancel={() => setCutModalOpen(false)}
        title="Cover shortfall"
        footer={null}
        centered
        destroyOnHidden
      >
        <Form
          form={cutForm}
          layout="vertical"
          requiredMark={false}
          onFinish={(values) => cutMutation.mutate(values)}
        >
          <Form.Item name="potId" label="Pot to lower" rules={[{ required: true }]}>
            <Select
              options={(planData?.rows ?? []).map((r) => ({ value: r.potId, label: r.potName }))}
            />
          </Form.Item>
          <Form.Item
            name="newAllocatedMajor"
            label="New amount for this pot"
            extra="Must be less than the current planned or allocated amount. The difference covers the shortfall."
            rules={[{ required: true }]}
          >
            <InputNumber min={0} precision={2} prefix={symbol} style={{ width: "100%" }} />
          </Form.Item>
          <Form.Item name="reason" label="Reason">
            <Input maxLength={200} placeholder="e.g. Shortfall cut" />
          </Form.Item>
          <Button type="primary" htmlType="submit" block loading={cutMutation.isPending}>
            Lower this pot
          </Button>
        </Form>
      </Modal>

      <Modal
        open={borrowModalOpen}
        onCancel={() => setBorrowModalOpen(false)}
        title="Borrow between pots"
        footer={null}
        centered
        destroyOnHidden
      >
        <Form
          form={borrowForm}
          layout="vertical"
          requiredMark={false}
          onFinish={(values) => borrowMutation.mutate(values)}
        >
          <Form.Item name="fromPotId" label="Borrow from" rules={[{ required: true }]}>
            <Select
              options={(planData?.rows ?? []).map((r) => ({ value: r.potId, label: r.potName }))}
            />
          </Form.Item>
          <Form.Item name="toPotId" label="Move to" rules={[{ required: true }]}>
            <Select
              options={(planData?.rows ?? []).map((r) => ({ value: r.potId, label: r.potName }))}
            />
          </Form.Item>
          <Form.Item name="amountMajor" label="Amount" rules={[{ required: true }]}>
            <InputNumber min={0.01} precision={2} prefix={symbol} style={{ width: "100%" }} />
          </Form.Item>
          <Form.Item name="restoreBy" label="Restore by (optional)">
            <DatePicker format="YYYY-MM-DD" style={{ width: "100%" }} />
          </Form.Item>
          <Form.Item name="reason" label="Reason (optional)">
            <Input maxLength={200} placeholder="e.g. Covered bills before next pay" />
          </Form.Item>
          <Button type="primary" htmlType="submit" block loading={borrowMutation.isPending}>
            Move the money
          </Button>
        </Form>
      </Modal>

      <Modal
        open={restoringBorrow !== null}
        onCancel={() => setRestoringBorrow(null)}
        title="Restore borrow"
        footer={null}
        centered
        destroyOnHidden
      >
        <Form
          form={restoreForm}
          layout="vertical"
          requiredMark={false}
          onFinish={(values) => {
            if (!restoringBorrow) return;
            restoreMutation.mutate({ borrowAdjustmentId: restoringBorrow.id, ...values });
          }}
        >
          <Form.Item name="fromPotId" label="Restore from pot" rules={[{ required: true }]}>
            <Select
              options={(planData?.rows ?? [])
                .filter((r) => r.potId !== restoringBorrow?.from_pot_id)
                .map((r) => ({ value: r.potId, label: r.potName }))}
            />
          </Form.Item>
          <Form.Item name="reason" label="Reason (optional)">
            <Input maxLength={200} placeholder="e.g. Restored from savings" />
          </Form.Item>
          <Button type="primary" htmlType="submit" block loading={restoreMutation.isPending}>
            Restore it
          </Button>
        </Form>
      </Modal>

      <Modal
        open={dueModalOpen}
        onCancel={() => setDueModalOpen(false)}
        title="Add due item"
        footer={null}
        centered
        destroyOnHidden
      >
        <Form
          form={dueForm}
          layout="vertical"
          requiredMark={false}
          initialValues={{
            kind: "statement" as DueItemKind,
            dueDate: dayjs(planData?.today ?? data.today),
            dueMajor: 0,
            paidMajor: 0,
          }}
          onFinish={(values) => upsertDueMutation.mutate(values)}
        >
          <Form.Item name="potId" label="Pot" rules={[{ required: true }]}>
            <Select
              options={(planData?.rows ?? []).map((r) => ({ value: r.potId, label: r.potName }))}
            />
          </Form.Item>
          <Form.Item name="kind" label="Type" rules={[{ required: true }]}>
            <Select
              options={[
                { label: "Card statement", value: "statement" },
                { label: "Bill", value: "bill" },
                { label: "Invoice", value: "invoice" },
                { label: "Other", value: "other" },
              ]}
            />
          </Form.Item>
          <Form.Item name="label" label="Label" rules={[{ required: true }]}>
            <Input maxLength={120} placeholder="e.g. Visa statement" />
          </Form.Item>
          <Form.Item name="closeDate" label="Statement close date (optional)">
            <DatePicker format="YYYY-MM-DD" style={{ width: "100%" }} />
          </Form.Item>
          <Form.Item name="dueDate" label="Due date" rules={[{ required: true }]}>
            <DatePicker format="YYYY-MM-DD" style={{ width: "100%" }} allowClear={false} />
          </Form.Item>
          <Form.Item name="dueMajor" label="Amount due" rules={[{ required: true }]}>
            <InputNumber min={0} precision={2} prefix={symbol} style={{ width: "100%" }} />
          </Form.Item>
          <Form.Item name="paidMajor" label="Amount paid">
            <InputNumber min={0} precision={2} prefix={symbol} style={{ width: "100%" }} />
          </Form.Item>
          <Button type="primary" htmlType="submit" block loading={upsertDueMutation.isPending}>
            Save due item
          </Button>
        </Form>
      </Modal>
    </div>
  );
}
