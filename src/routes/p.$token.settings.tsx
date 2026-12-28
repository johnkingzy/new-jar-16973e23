import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button, Collapse, Tag } from "antd";
import { History, RotateCcw, Trash2 } from "lucide-react";
import { OwnerOnly } from "@/components/OwnerOnly";
import { SectionTabs } from "@/components/SectionTabs";
import { SettingsForm } from "@/components/SettingsForm";
import { useJarSection } from "@/hooks/use-pot-data";
import { usePotMutations } from "@/hooks/use-pot-mutations";
import { listAuditLog, listDeletedItems } from "@/lib/pots.functions";

export const Route = createFileRoute("/p/$token/settings")({
  component: SettingsPage,
});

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
  const [openPanels, setOpenPanels] = useState<string[]>([]);
  const listDeletedFn = useServerFn(listDeletedItems);
  const listAuditFn = useServerFn(listAuditLog);

  const mutations = usePotMutations(token, scopeId, {
    onEntryCreated: () => undefined,
    onEntryUpdated: () => undefined,
    onPersonSaved: () => undefined,
  });

  const deletedOpen = openPanels.includes("deleted");
  const auditOpen = openPanels.includes("audit");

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
      />

      <div className="mt-8">
        <Collapse
          activeKey={openPanels}
          onChange={(keys) => setOpenPanels(Array.isArray(keys) ? keys.map(String) : [String(keys)])}
          items={[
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
                      className="flex items-center justify-between gap-3 rounded-xl p-3"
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
                      className="flex items-center justify-between gap-3 rounded-xl p-2.5 text-sm"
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
    </OwnerOnly>
  );
}
