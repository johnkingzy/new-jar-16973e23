import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button, DatePicker, Form, Input, InputNumber, Modal, Select, Tag } from "antd";
import dayjs from "dayjs";
import { CheckCircle2, Plus, Sparkles } from "lucide-react";
import { useJarSection } from "@/hooks/use-pot-data";
import { useNotify } from "@/hooks/use-notify";
import { usePotMutations } from "@/hooks/use-pot-mutations";
import { formatCurrency } from "@/lib/jar-format";
import { toMinorUnits } from "@/lib/jar-totals";
import {
  closeFundingPeriod,
  createFundingPeriod,
  fillPeriodFromPlans,
  getPlanningData,
  upsertPotPlan,
} from "@/lib/planning.functions";
import type { CarryRule, PlanningCadence } from "@/db/types";
import type { PotPlanViewRow } from "@/lib/planning.server";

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
  const [periodForm] = Form.useForm();
  const [planForm] = Form.useForm();

  const getPlanningFn = useServerFn(getPlanningData);
  const createPeriodFn = useServerFn(createFundingPeriod);
  const upsertPlanFn = useServerFn(upsertPotPlan);
  const fillFromPlansFn = useServerFn(fillPeriodFromPlans);
  const closePeriodFn = useServerFn(closeFundingPeriod);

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
    }) =>
      upsertPlanFn({
        data: {
          token,
          potId: values.potId,
          plannedCents: toMinorUnits(values.plannedMajor),
          carryRule: values.carryRule,
          carryCapCents: values.carryCapMajor != null ? toMinorUnits(values.carryCapMajor) : null,
          fillPriority: values.fillPriority,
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
          ? "Filled in priority order — shortfall remains"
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

  if (!data) return null;

  const isOwner = data.permission === "owner";
  const canPlanWrite = isOwner || data.permission === "editor";
  const symbol = data.pot.currency_symbol;
  const planData = planningQuery.data;

  if (!data.settings.planning_enabled) {
    return (
      <div className="space-y-4 rounded-2xl p-5" style={{ background: "var(--color-secondary)" }}>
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
          className="grid grid-cols-2 gap-3 rounded-2xl p-4 sm:grid-cols-4"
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
            icon={<Sparkles size={15} />}
            loading={fillMutation.isPending}
            onClick={() => fillMutation.mutate(activePeriod.id)}
          >
            Fill from plans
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
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl p-3"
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
            cadence: "fortnightly" as PlanningCadence,
            expectedMajor: 0,
          }}
          onFinish={(values) => createPeriodMutation.mutate(values)}
        >
          <Form.Item name="periodDate" label="Date" rules={[{ required: true }]}>
            <DatePicker format="YYYY-MM-DD" style={{ width: "100%" }} allowClear={false} />
          </Form.Item>
          <Form.Item name="cadence" label="Cadence" rules={[{ required: true }]}>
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
          <Form.Item name="carryCapMajor" label="Carry cap (optional)">
            <InputNumber min={0} precision={2} prefix={symbol} style={{ width: "100%" }} />
          </Form.Item>
          <Form.Item
            name="fillPriority"
            label="Fill priority (lower fills first)"
            rules={[{ required: true }]}
          >
            <InputNumber min={0} max={10000} style={{ width: "100%" }} />
          </Form.Item>
          <Button type="primary" htmlType="submit" block loading={upsertPlanMutation.isPending}>
            Save plan
          </Button>
        </Form>
      </Modal>
    </div>
  );
}
