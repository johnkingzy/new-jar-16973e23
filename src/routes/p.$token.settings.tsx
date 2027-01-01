import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Alert, Button, Checkbox, Collapse, Form, Input, Modal, Select, Tag } from "antd";
import { Filter, History, Inbox, KeyRound, Layers, Plus, RotateCcw, Trash2 } from "lucide-react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { OwnerOnly } from "@/components/OwnerOnly";
import { PlanningSetupModal } from "@/components/PlanningSetupModal";
import { SectionTabs } from "@/components/SectionTabs";
import { SettingsForm } from "@/components/SettingsForm";
import { useNotify } from "@/hooks/use-notify";
import { useJarSection } from "@/hooks/use-pot-data";
import { usePotMutations } from "@/hooks/use-pot-mutations";
import { formatCurrency } from "@/lib/jar-format";
import { listAuditLog, listDeletedItems } from "@/lib/pots.functions";
import {
  confirmReviewFacts,
  createApiToken,
  decideChangeRequest,
  deleteMerchantPotRule,
  dismissReviewFacts,
  listApiTokens,
  listChangeRequests,
  listMerchantPotRules,
  listReviewQueue,
  revokeApiToken,
  upsertMerchantPotRule,
} from "@/lib/imports.functions";
import { applyPresetToJar } from "@/lib/planning.functions";
import { JAR_PRESETS } from "@/lib/presets";
import type { ApiTokenScope } from "@/db/types";

export const Route = createFileRoute("/p/$token/settings")({
  component: SettingsPage,
});

const SCOPE_LABEL: Record<ApiTokenScope, string> = {
  "pots:read": "Read this jar",
  "pots:write": "Request changes for review",
  "pots:import": "Stage imported rows",
  "pots:delete": "Request deletes for review",
  "pots:confirm": "Apply or reject changes without review",
};

const CHANGE_TOOL_LABEL: Record<string, string> = {
  create_pot: "Add a jar",
  update_pot: "Change a jar",
  create_entry: "Add an entry",
  update_entry: "Change an entry",
  move_between_jars: "Move money between jars",
  create_repeat: "Add a repeat",
  update_repeat: "Change a repeat",
  stop_repeat: "Stop a repeat",
  create_funding_period: "Add a funding period",
  allocate_period: "Fill a funding period",
  record_adjustment: "Record a plan adjustment",
  upsert_due_item: "Save a due item",
  delete_entry: "Remove an entry",
  delete_pot: "Remove a jar",
  restore: "Restore a deleted item",
};

function formatTimestamp(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function SettingsPage() {
  const { data, token, scopeId } = useJarSection();
  const queryClient = useQueryClient();
  const notify = useNotify();
  const [openPanels, setOpenPanels] = useState<string[]>([]);
  const [tokenModalOpen, setTokenModalOpen] = useState(false);
  const [planningSetupOpen, setPlanningSetupOpen] = useState(false);
  const [createdRawToken, setCreatedRawToken] = useState<string | null>(null);
  const [revokingToken, setRevokingToken] = useState<{ id: string; name: string } | null>(null);
  const [removingRule, setRemovingRule] = useState<{ id: string; pattern: string } | null>(null);
  const [reviewPersonByFact, setReviewPersonByFact] = useState<Record<string, string | undefined>>({});
  const [selectedReviewIds, setSelectedReviewIds] = useState<string[]>([]);
  const [rulePattern, setRulePattern] = useState("");
  const [ruleTargetPotId, setRuleTargetPotId] = useState<string | undefined>(undefined);
  const [tokenForm] = Form.useForm<{ name: string; scopes: ApiTokenScope[] }>();
  const listDeletedFn = useServerFn(listDeletedItems);
  const listAuditFn = useServerFn(listAuditLog);
  const listTokensFn = useServerFn(listApiTokens);
  const createTokenFn = useServerFn(createApiToken);
  const revokeTokenFn = useServerFn(revokeApiToken);
  const listReviewFn = useServerFn(listReviewQueue);
  const confirmReviewFn = useServerFn(confirmReviewFacts);
  const dismissReviewFn = useServerFn(dismissReviewFacts);
  const listRulesFn = useServerFn(listMerchantPotRules);
  const upsertRuleFn = useServerFn(upsertMerchantPotRule);
  const deleteRuleFn = useServerFn(deleteMerchantPotRule);
  const listChangesFn = useServerFn(listChangeRequests);
  const decideChangeFn = useServerFn(decideChangeRequest);
  const applyPresetFn = useServerFn(applyPresetToJar);

  const mutations = usePotMutations(token, scopeId, {
    onEntryCreated: () => undefined,
    onEntryUpdated: () => undefined,
    onPersonSaved: () => undefined,
  });

  const deletedOpen = openPanels.includes("deleted");
  const auditOpen = openPanels.includes("audit");
  const tokensOpen = openPanels.includes("tokens");
  const reviewOpen = openPanels.includes("review");
  const rulesOpen = openPanels.includes("rules");

  const rulesQuery = useQuery({
    queryKey: ["pot-merchant-rules", token],
    queryFn: () => listRulesFn({ data: { token } }),
    enabled: Boolean(data && data.permission === "owner" && rulesOpen),
  });

  const upsertRuleMutation = useMutation({
    mutationFn: (input: { merchantPattern: string; targetPotId: string }) =>
      upsertRuleFn({ data: { token, ...input } }),
    onSuccess: () => {
      setRulePattern("");
      void queryClient.invalidateQueries({ queryKey: ["pot-merchant-rules", token] });
      void queryClient.invalidateQueries({ queryKey: ["pot-audit", token] });
      notify.ok("Merchant rule saved");
    },
    onError: (err: Error) => notify.fail(err.message),
  });

  const deleteRuleMutation = useMutation({
    mutationFn: (ruleId: string) => deleteRuleFn({ data: { token, ruleId } }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["pot-merchant-rules", token] });
      void queryClient.invalidateQueries({ queryKey: ["pot-audit", token] });
      notify.ok("Merchant rule removed");
    },
    onError: (err: Error) => notify.fail(err.message),
  });

  const deletedQuery = useQuery({
    queryKey: ["pot-deleted", token],
    queryFn: () => listDeletedFn({ data: { token } }),
    enabled: Boolean(data && data.permission === "owner" && deletedOpen),
  });

  const auditQuery = useQuery({
    queryKey: ["pot-audit", token],
    queryFn: () => listAuditFn({ data: { token, limit: 50 } }),
    enabled: Boolean(data && data.permission === "owner" && auditOpen),
  });

  const tokensQuery = useQuery({
    queryKey: ["pot-api-tokens", token],
    queryFn: () => listTokensFn({ data: { token } }),
    enabled: Boolean(data && data.permission === "owner" && tokensOpen),
  });

  const reviewQuery = useQuery({
    queryKey: ["pot-review-queue", token],
    queryFn: () => listReviewFn({ data: { token } }),
    enabled: Boolean(data && reviewOpen),
  });

  const changesQuery = useQuery({
    queryKey: ["pot-change-requests", token],
    queryFn: () => listChangesFn({ data: { token, status: "pending" } }),
    enabled: Boolean(data && data.permission === "owner" && reviewOpen),
  });

  const decideChangeMutation = useMutation({
    mutationFn: (input: { changeRequestId: string; decision: "confirmed" | "rejected" }) =>
      decideChangeFn({ data: { token, ...input } }),
    onSuccess: (_res, vars) => {
      void queryClient.invalidateQueries({ queryKey: ["pot-change-requests", token] });
      void queryClient.invalidateQueries({ queryKey: ["pot", token] });
      void queryClient.invalidateQueries({ queryKey: ["pot-planning", token] });
      void queryClient.invalidateQueries({ queryKey: ["pot-audit", token] });
      notify.ok(
        vars.decision === "confirmed"
          ? "Change applied"
          : "Change rejected. Nothing in the jar changed.",
      );
    },
    onError: (err: Error) => notify.fail(err.message),
  });

  const applyPresetMutation = useMutation({
    mutationFn: (presetId: string) => applyPresetFn({ data: { token, presetId } }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["pot", token] });
      void queryClient.invalidateQueries({ queryKey: ["pot-planning", token] });
      void queryClient.invalidateQueries({ queryKey: ["pot-audit", token] });
      notify.ok(
        res.createdSubJars.length > 0
          ? `Preset applied (${res.createdSubJars.length} sub-jars added)`
          : "Preset settings applied",
      );
    },
    onError: (err: Error) => notify.fail(err.message),
  });

  const createTokenMutation = useMutation({
    mutationFn: (values: { name: string; scopes: ApiTokenScope[] }) =>
      createTokenFn({ data: { token, name: values.name, scopes: values.scopes } }),
    onSuccess: (res) => {
      setCreatedRawToken(res.rawToken);
      setTokenModalOpen(false);
      tokenForm.resetFields();
      void queryClient.invalidateQueries({ queryKey: ["pot-api-tokens", token] });
      notify.ok("Token created. Copy it now. It won't be shown again.");
    },
    onError: (err: Error) => notify.fail(err.message),
  });

  const revokeTokenMutation = useMutation({
    mutationFn: (tokenId: string) => revokeTokenFn({ data: { token, tokenId } }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["pot-api-tokens", token] });
      notify.ok("API token revoked");
    },
    onError: (err: Error) => notify.fail(err.message),
  });

  const confirmFactMutation = useMutation({
    mutationFn: (input: {
      factIds: string[];
      personId?: string | null;
      personByFactId?: Record<string, string | null>;
      treatMatchedPostedAsSame?: boolean | undefined;
    }) =>
      confirmReviewFn({
        data: {
          token,
          factIds: input.factIds,
          ...(input.personId !== undefined ? { personId: input.personId } : {}),
          ...(input.personByFactId ? { personByFactId: input.personByFactId } : {}),
          ...(input.treatMatchedPostedAsSame !== undefined
            ? { treatMatchedPostedAsSame: input.treatMatchedPostedAsSame }
            : {}),
        },
      }),
    onSuccess: (result) => {
      setSelectedReviewIds([]);
      void queryClient.invalidateQueries({ queryKey: ["pot-review-queue", token] });
      void queryClient.invalidateQueries({ queryKey: ["pot", token] });
      void queryClient.invalidateQueries({ queryKey: ["pot-planning", token] });
      notify.ok(
        result.booked === 1 ? "Review row saved" : `${result.booked} review rows saved`,
      );
    },
    onError: (err: Error) => {
      void queryClient.invalidateQueries({ queryKey: ["pot-review-queue", token] });
      notify.fail(err.message);
    },
  });

  const dismissFactMutation = useMutation({
    mutationFn: (factIds: string[]) => dismissReviewFn({ data: { token, factIds } }),
    onSuccess: (result) => {
      setSelectedReviewIds([]);
      void queryClient.invalidateQueries({ queryKey: ["pot-review-queue", token] });
      notify.ok(
        result.dismissed === 1
          ? "Import left out of the jar"
          : `${result.dismissed} imports left out of the jar`,
      );
    },
    onError: (err: Error) => notify.fail(err.message),
  });

  if (!data) return null;

  return (
    <OwnerOnly>
      <SectionTabs
        token={token}
        label="Settings"
        tabs={[
          { label: "Settings", to: "/p/$token/settings", active: true },
          { label: "People", to: "/p/$token/people", active: false },
        ]}
      />
      <SettingsForm
        key={`${data.pot.id}:${data.settings.timezone}:${data.settings.person_required}:${data.settings.planning_enabled}:${data.settings.period_label}`}
        pot={{
          name: data.pot.name,
          timezone: data.settings.timezone,
          personRequired: data.settings.person_required,
          planningEnabled: data.settings.planning_enabled,
          periodLabel: data.settings.period_label,
        }}
        currency={data.pot.currency}
        onSave={(settings) => mutations.updateSettings.mutate(settings)}
        onRequestEnablePlanning={() => setPlanningSetupOpen(true)}
      />

      <div className="mt-8 space-y-4">
        {createdRawToken && (
          <Alert
            type="success"
            showIcon
            closable
            onClose={() => setCreatedRawToken(null)}
            message="Copy this token now. It won't be shown again."
            description={<code className="break-all text-xs">{createdRawToken}</code>}
          />
        )}
        <Collapse
          activeKey={openPanels}
          onChange={(keys) => setOpenPanels(Array.isArray(keys) ? keys.map(String) : [String(keys)])}
          items={[
            {
              key: "review",
              label: (
                <span className="inline-flex items-center gap-2 font-semibold">
                  <Inbox size={15} />
                  Review queue
                </span>
              ),
              children: reviewQuery.isLoading || changesQuery.isLoading ? (
                <p className="jar-empty">Loading review queue…</p>
              ) : (!reviewQuery.data || reviewQuery.data.length === 0) &&
                (!changesQuery.data || changesQuery.data.length === 0) ? (
                <p className="jar-empty">Nothing waiting for review.</p>
              ) : (
                <div className="space-y-3">
                  <p className="m-0 text-xs text-muted-foreground">
                    Imported rows and requested changes wait here until you book them, link a
                    duplicate, or leave them out.
                  </p>
                  {changesQuery.data && changesQuery.data.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-xs font-semibold uppercase text-muted-foreground">
                        Changes waiting for you
                      </div>
                      {changesQuery.data.map((req) => (
                        <div
                          key={req.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background p-3 text-sm"
                          style={{ background: "var(--color-secondary)" }}
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Tag color={req.kind === "delete" ? "red" : "purple"}>
                                {CHANGE_TOOL_LABEL[req.tool] ?? req.tool}
                              </Tag>
                              <span className="text-xs text-muted-foreground">
                                {formatTimestamp(req.created_at)}
                              </span>
                            </div>
                            <code className="mt-1 block break-all text-xs text-muted-foreground">
                              {JSON.stringify(req.payload)}
                            </code>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <Button
                              size="small"
                              type="primary"
                              loading={decideChangeMutation.isPending}
                              onClick={() =>
                                decideChangeMutation.mutate({
                                  changeRequestId: req.id,
                                  decision: "confirmed",
                                })
                              }
                            >
                              Apply
                            </Button>
                            <Button
                              size="small"
                              loading={decideChangeMutation.isPending}
                              onClick={() =>
                                decideChangeMutation.mutate({
                                  changeRequestId: req.id,
                                  decision: "rejected",
                                })
                              }
                            >
                              Reject
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  {(reviewQuery.data ?? []).length > 0 && (
                    <div className="space-y-2">
                      {(reviewQuery.data ?? []).length === 100 && (
                        <p className="m-0 text-xs text-muted-foreground">
                          Showing the newest 100. Older rows stay waiting.
                        </p>
                      )}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Checkbox
                          checked={
                            selectedReviewIds.length > 0 &&
                            selectedReviewIds.length === (reviewQuery.data ?? []).length
                          }
                          indeterminate={
                            selectedReviewIds.length > 0 &&
                            selectedReviewIds.length < (reviewQuery.data ?? []).length
                          }
                          onChange={(e) =>
                            setSelectedReviewIds(
                              e.target.checked ? (reviewQuery.data ?? []).map((item) => item.id) : [],
                            )
                          }
                        >
                          Select all shown
                        </Checkbox>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Button
                            size="small"
                            type="primary"
                            disabled={
                              selectedReviewIds.length === 0 ||
                              (reviewQuery.data ?? []).some((item) => {
                                if (!selectedReviewIds.includes(item.id)) return false;
                                const pickedPersonId =
                                  reviewPersonByFact[item.id] ?? item.personId ?? null;
                                return data.settings.person_required && !pickedPersonId;
                              })
                            }
                            loading={confirmFactMutation.isPending}
                            onClick={() => {
                              const personByFactId: Record<string, string | null> = {};
                              for (const item of reviewQuery.data ?? []) {
                                if (!selectedReviewIds.includes(item.id)) continue;
                                personByFactId[item.id] =
                                  reviewPersonByFact[item.id] ?? item.personId ?? null;
                              }
                              confirmFactMutation.mutate({
                                factIds: selectedReviewIds,
                                personByFactId,
                                treatMatchedPostedAsSame: true,
                              });
                            }}
                          >
                            Book selected
                          </Button>
                          <Button
                            size="small"
                            disabled={selectedReviewIds.length === 0}
                            loading={dismissFactMutation.isPending}
                            onClick={() => dismissFactMutation.mutate(selectedReviewIds)}
                          >
                            Don't book selected
                          </Button>
                        </div>
                      </div>
                      {selectedReviewIds.length > 0 &&
                        (reviewQuery.data ?? []).some(
                          (item) =>
                            selectedReviewIds.includes(item.id) &&
                            item.matchedEntryState === "posted",
                        ) && (
                          <p className="m-0 text-xs text-muted-foreground">
                            Possible duplicates in this selection will be linked to the existing
                            entry, not booked again.
                          </p>
                        )}
                    </div>
                  )}
                  {(reviewQuery.data ?? []).map((item) => {
                    const pickedPersonId = reviewPersonByFact[item.id] ?? item.personId ?? null;
                    const needsPerson = data.settings.person_required && !pickedPersonId;
                    return (
                      <div
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background p-3 text-sm"
                        style={{ background: "var(--color-secondary)" }}
                      >
                        <div className="flex min-w-0 items-start gap-2">
                          <Checkbox
                            checked={selectedReviewIds.includes(item.id)}
                            onChange={(e) =>
                              setSelectedReviewIds((prev) =>
                                e.target.checked
                                  ? [...prev, item.id]
                                  : prev.filter((id) => id !== item.id),
                              )
                            }
                          />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-semibold number-tabular">
                                {item.direction === "in" ? "+" : "−"}
                                {formatCurrency(data.pot.currency_symbol, item.amount)}
                              </span>
                              <span>{item.merchant || item.note || "Imported row"}</span>
                              <Tag>{item.sourceKind === "integration" ? "Connection" : "Upload"}</Tag>
                              {item.entryState === "pending" && (
                                <Tag color="gold">Not posted yet</Tag>
                              )}
                              {item.matchedEntryState === "pending" && (
                                <Tag color="blue">Matches a pending entry</Tag>
                              )}
                              {item.matchedEntryState === "posted" && (
                                <Tag color="orange">Looks already booked</Tag>
                              )}
                            </div>
                            <div className="text-xs text-muted-foreground">
                              {item.entryDate} · {item.targetPotName}
                            </div>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {data.settings.person_required && (
                            <Select
                              size="small"
                              placeholder="Who"
                              style={{ minWidth: 120 }}
                              value={pickedPersonId ?? undefined}
                              onChange={(val) =>
                                setReviewPersonByFact((prev) => ({ ...prev, [item.id]: val }))
                              }
                              options={data.people
                                .filter((p) => !p.archived)
                                .map((p) => ({ value: p.id, label: p.name }))}
                            />
                          )}
                          <Button
                            size="small"
                            type="primary"
                            disabled={needsPerson}
                            loading={confirmFactMutation.isPending}
                            onClick={() =>
                              confirmFactMutation.mutate({
                                factIds: [item.id],
                                personId: pickedPersonId,
                                treatMatchedPostedAsSame: true,
                              })
                            }
                          >
                            {item.matchedEntryState === "posted" ? "Link to existing" : "Book"}
                          </Button>
                          {item.matchedEntryState === "posted" && (
                            <Button
                              size="small"
                              disabled={needsPerson}
                              loading={confirmFactMutation.isPending}
                              onClick={() =>
                                confirmFactMutation.mutate({
                                  factIds: [item.id],
                                  personId: pickedPersonId,
                                  treatMatchedPostedAsSame: false,
                                })
                              }
                            >
                              Book as new
                            </Button>
                          )}
                          <Button
                            size="small"
                            loading={dismissFactMutation.isPending}
                            onClick={() => dismissFactMutation.mutate([item.id])}
                          >
                            Don't book
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ),
            },
            {
              key: "rules",
              label: (
                <span className="inline-flex items-center gap-2 font-semibold">
                  <Filter size={15} />
                  Merchant rules
                </span>
              ),
              children: (
                <div className="space-y-3">
                  <p className="text-xs text-muted-foreground">
                    Send imported rows that match a merchant name to a jar.
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      size="small"
                      style={{ flex: "1 1 180px" }}
                      placeholder="Merchant name, e.g. Whole Foods"
                      value={rulePattern}
                      onChange={(e) => setRulePattern(e.target.value)}
                    />
                    <Select
                      size="small"
                      style={{ minWidth: 160 }}
                      placeholder="Put in this jar"
                      value={ruleTargetPotId}
                      onChange={(val) => setRuleTargetPotId(val)}
                      options={[
                        { value: data.pot.id, label: `${data.pot.name} (Main)` },
                        ...data.children.map((s) => ({ value: s.id, label: s.name })),
                      ]}
                    />
                    <Button
                      size="small"
                      type="primary"
                      icon={<Plus size={14} />}
                      disabled={!rulePattern.trim() || !ruleTargetPotId}
                      loading={upsertRuleMutation.isPending}
                      onClick={() => {
                        if (!rulePattern.trim() || !ruleTargetPotId) return;
                        upsertRuleMutation.mutate({
                          merchantPattern: rulePattern.trim(),
                          targetPotId: ruleTargetPotId,
                        });
                      }}
                    >
                      Add rule
                    </Button>
                  </div>
                  {rulesQuery.isLoading ? (
                    <p className="jar-empty">Loading merchant rules…</p>
                  ) : !rulesQuery.data || rulesQuery.data.length === 0 ? (
                    <p className="jar-empty">No merchant rules yet.</p>
                  ) : (
                    <div className="space-y-2">
                      {rulesQuery.data.map((rule) => (
                        <div
                          key={rule.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background p-3 text-sm"
                          style={{ background: "var(--color-secondary)" }}
                        >
                          <div className="min-w-0">
                            <span className="font-mono text-xs">{rule.merchantPattern}</span>
                            <span className="mx-2 text-muted-foreground">→</span>
                            <span className="font-medium">{rule.targetPotName}</span>
                          </div>
                          <Button
                            size="small"
                            danger
                            loading={deleteRuleMutation.isPending}
                            onClick={() =>
                              setRemovingRule({ id: rule.id, pattern: rule.merchantPattern })
                            }
                          >
                            Remove
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ),
            },
            {
              key: "tokens",
              label: (
                <span className="inline-flex items-center gap-2 font-semibold">
                  <KeyRound size={15} />
                  API & integration tokens
                </span>
              ),
              children: (
                <div className="space-y-3">
                  <Button
                    size="small"
                    icon={<Plus size={14} />}
                    onClick={() => setTokenModalOpen(true)}
                  >
                    New API token
                  </Button>
                  {tokensQuery.isLoading ? (
                    <p className="jar-empty">Loading tokens…</p>
                  ) : !tokensQuery.data || tokensQuery.data.length === 0 ? (
                    <p className="jar-empty">No API tokens yet.</p>
                  ) : (
                    <div className="space-y-2">
                      {tokensQuery.data.map((t) => (
                        <div
                          key={t.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background p-3 text-sm"
                          style={{ background: "var(--color-secondary)" }}
                        >
                          <div className="min-w-0">
                            <div className="font-semibold">
                              {t.name}{" "}
                              {t.revokedAt && <Tag color="red">revoked</Tag>}
                            </div>
                            <div className="mt-0.5 flex flex-wrap gap-1">
                              {t.scopes.map((s) => (
                                <Tag key={s}>{SCOPE_LABEL[s] ?? s}</Tag>
                              ))}
                            </div>
                          </div>
                          {!t.revokedAt && (
                            <Button
                              size="small"
                              danger
                              loading={revokeTokenMutation.isPending}
                              onClick={() => setRevokingToken({ id: t.id, name: t.name })}
                            >
                              Revoke
                            </Button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ),
            },
            {
              key: "presets",
              label: (
                <span className="inline-flex items-center gap-2 font-semibold">
                  <Layers size={15} />
                  Starter presets
                </span>
              ),
              children: (
                <div className="space-y-2">
                  <p className="text-xs text-muted-foreground">
                    Presets configure planning settings and add any missing sub-jars. Existing entries
                    are never deleted.
                  </p>
                  {JAR_PRESETS.map((preset) => (
                    <div
                      key={preset.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background p-3 text-sm"
                      style={{ background: "var(--color-secondary)" }}
                    >
                      <div className="min-w-0">
                        <div className="font-semibold">
                          {preset.name}{" "}
                          {data.settings.preset_id === preset.id && <Tag color="green">active</Tag>}
                        </div>
                        <div className="text-xs text-muted-foreground">{preset.description}</div>
                      </div>
                      <Button
                        size="small"
                        loading={applyPresetMutation.isPending}
                        onClick={() => applyPresetMutation.mutate(preset.id)}
                      >
                        Apply
                      </Button>
                    </div>
                  ))}
                </div>
              ),
            },
            {
              key: "deleted",
              label: (
                <span className="inline-flex items-center gap-2 font-semibold">
                  <Trash2 size={15} />
                  Recently deleted (30-day restore)
                </span>
              ),
              children: deletedQuery.isLoading ? (
                <p className="jar-empty">Loading deleted items…</p>
              ) : !deletedQuery.data || deletedQuery.data.length === 0 ? (
                <p className="jar-empty">Nothing deleted in the last 30 days.</p>
              ) : (
                <div className="space-y-2">
                  {deletedQuery.data.map((item) => (
                    <div
                      key={item.deleteGroup}
                      className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background p-3"
                      style={{ background: "var(--color-secondary)" }}
                    >
                      <div className="min-w-0">
                        <div className="truncate font-semibold">{item.label}</div>
                        <div className="text-xs text-muted-foreground">
                          {item.detail ? `${item.detail} · ` : ""}
                          Deleted {formatTimestamp(item.deletedAt)}
                        </div>
                      </div>
                      <Button
                        size="small"
                        icon={<RotateCcw size={14} />}
                        loading={mutations.restoreDeleteGroup.isPending}
                        onClick={() => mutations.restoreDeleteGroup.mutate(item.deleteGroup)}
                      >
                        Restore
                      </Button>
                    </div>
                  ))}
                </div>
              ),
            },
            {
              key: "audit",
              label: (
                <span className="inline-flex items-center gap-2 font-semibold">
                  <History size={15} />
                  Audit log
                </span>
              ),
              children: auditQuery.isLoading ? (
                <p className="jar-empty">Loading audit log…</p>
              ) : !auditQuery.data || auditQuery.data.length === 0 ? (
                <p className="jar-empty">No recorded changes yet.</p>
              ) : (
                <div className="space-y-2">
                  {auditQuery.data.map((entry) => (
                    <div
                      key={entry.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background p-2.5 text-sm"
                      style={{ background: "var(--color-secondary)" }}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Tag>{entry.action}</Tag>
                          <span className="font-medium">{entry.entity}</span>
                          <span className="text-xs text-muted-foreground">via {entry.source}</span>
                        </div>
                        <div className="mt-0.5 text-xs text-muted-foreground">
                          {formatTimestamp(entry.at)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ),
            },
          ]}
        />
      </div>

      <PlanningSetupModal
        open={planningSetupOpen}
        onClose={() => setPlanningSetupOpen(false)}
        token={token}
        currencySymbol={data.pot.currency_symbol}
        defaultPeriodLabel={data.settings.period_label}
        todayDate={data.today}
        pots={
          data.children.length > 0
            ? data.children.map((s) => ({ id: s.id, name: s.name }))
            : [{ id: data.pot.id, name: data.pot.name }]
        }
      />

      <Modal
        open={tokenModalOpen}
        onCancel={() => setTokenModalOpen(false)}
        title="New API token"
        footer={null}
        centered
        destroyOnHidden
      >
        <p className="mb-3 text-xs text-muted-foreground">
          You'll see the token once, after you create it. Copy it then.
        </p>
        <Form
          form={tokenForm}
          layout="vertical"
          requiredMark={false}
          initialValues={{ scopes: ["pots:read", "pots:write", "pots:import"] as ApiTokenScope[] }}
          onFinish={(values) => createTokenMutation.mutate(values)}
        >
          <Form.Item name="name" label="Token name" rules={[{ required: true }]}>
            <Input maxLength={80} placeholder="e.g. Monthly statement sync" />
          </Form.Item>
          <Form.Item name="scopes" label="This token can" rules={[{ required: true }]}>
            <Checkbox.Group
              options={[
                { label: SCOPE_LABEL["pots:read"], value: "pots:read" },
                { label: SCOPE_LABEL["pots:write"], value: "pots:write" },
                { label: SCOPE_LABEL["pots:import"], value: "pots:import" },
                { label: SCOPE_LABEL["pots:delete"], value: "pots:delete" },
                { label: SCOPE_LABEL["pots:confirm"], value: "pots:confirm" },
              ]}
            />
          </Form.Item>
          <Button type="primary" htmlType="submit" block loading={createTokenMutation.isPending}>
            Create token
          </Button>
        </Form>
      </Modal>

      <ConfirmDialog
        open={revokingToken !== null}
        onOpenChange={(open) => !open && setRevokingToken(null)}
        title={revokingToken ? `Revoke ${revokingToken.name}?` : "Revoke this token?"}
        description="Anything using this token stops working immediately. You can't turn it back on."
        confirmLabel="Revoke it"
        destructive
        pending={revokeTokenMutation.isPending}
        onConfirm={() => {
          if (!revokingToken) return;
          revokeTokenMutation.mutate(revokingToken.id);
          setRevokingToken(null);
        }}
      />

      <ConfirmDialog
        open={removingRule !== null}
        onOpenChange={(open) => !open && setRemovingRule(null)}
        title={removingRule ? `Remove the rule for ${removingRule.pattern}?` : "Remove this rule?"}
        description="Imported rows will stop going to that jar automatically. You can't restore this rule."
        confirmLabel="Remove it"
        destructive
        pending={deleteRuleMutation.isPending}
        onConfirm={() => {
          if (!removingRule) return;
          deleteRuleMutation.mutate(removingRule.id);
          setRemovingRule(null);
        }}
      />
    </OwnerOnly>
  );
}
