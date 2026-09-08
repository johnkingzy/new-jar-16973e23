import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import type { Dayjs } from "dayjs";
import {
  Button,
  DatePicker,
  Empty,
  Input,
  Segmented,
  Select,
  Space,
  Table,
  Tooltip,
  Typography,
} from "antd";
import { Pencil, Repeat, Trash2 } from "lucide-react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { EntryEditModal } from "@/components/EntryEditModal";
import { EntryRow } from "@/components/EntryRow";
import { useJarSection } from "@/hooks/use-pot-data";
import { usePotMutations } from "@/hooks/use-pot-mutations";
import {
  formatCurrency,
  formatFullDay,
  formatHeadingDay,
  settledEntries,
  type EntryRecord,
} from "@/lib/jar-format";

export const Route = createFileRoute("/p/$token/activity")({
  component: ActivityPage,
});

function groupByDate(entries: EntryRecord[]) {
  const groups: { date: string; items: EntryRecord[] }[] = [];
  for (const entry of entries) {
    const last = groups[groups.length - 1];
    if (last && last.date === entry.entry_date) last.items.push(entry);
    else groups.push({ date: entry.entry_date, items: [entry] });
  }
  return groups;
}

function ActivityPage() {
  const { data, token, scopeId, canEdit } = useJarSection();
  const [editing, setEditing] = useState<EntryRecord | null>(null);
  const [deleting, setDeleting] = useState<EntryRecord | null>(null);
  const [personId, setPersonId] = useState<string>("all");
  const [direction, setDirection] = useState<"all" | "in" | "out">("all");
  const [from, setFrom] = useState<Dayjs | null>(null);
  const [to, setTo] = useState<Dayjs | null>(null);
  const [query, setQuery] = useState("");
  const [narrow, setNarrow] = useState(false);

  const mutations = usePotMutations(token, scopeId, {
    onEntryCreated: () => undefined,
    onEntryUpdated: () => setEditing(null),
    onPersonSaved: () => undefined,
  });

  const settled = useMemo(() => (data ? settledEntries(data.entries) : []), [data]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const fromDay = from?.format("YYYY-MM-DD");
    const toDay = to?.format("YYYY-MM-DD");
    return settled.filter((entry) => {
      if (personId !== "all" && entry.person_id !== personId) return false;
      if (direction !== "all" && entry.direction !== direction) return false;
      if (fromDay && entry.entry_date < fromDay) return false;
      if (toDay && entry.entry_date > toDay) return false;
      if (needle && !(entry.note ?? "").toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [settled, personId, direction, from, to, query]);

  const groups = useMemo(() => groupByDate(filtered), [filtered]);

  if (!data) return null;

  const personName = (id: string | null) => data.people.find((p) => p.id === id)?.name;

  return (
    <div className="space-y-4">
      {settled.length > 0 && (
        <div>
          <button type="button" className="tape-narrow" onClick={() => setNarrow((n) => !n)}>
            {narrow ? "Hide filters" : "Narrow this tape"}
          </button>
          {narrow && (
            <div className="activity-filters mt-3">
              <Input.Search
                allowClear
                placeholder="Search notes"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <Select
                value={personId}
                onChange={setPersonId}
                options={[
                  { value: "all", label: "Everyone" },
                  ...data.people.map((p) => ({ value: p.id, label: p.name })),
                ]}
              />
              <Segmented
                block
                value={direction}
                onChange={(value) => setDirection(value as "all" | "in" | "out")}
                options={[
                  { label: "All", value: "all" },
                  { label: "In", value: "in" },
                  { label: "Out", value: "out" },
                ]}
              />
              <DatePicker
                value={from}
                onChange={(next) => setFrom(next)}
                placeholder="From"
                allowClear
                inputReadOnly
                style={{ width: "100%" }}
              />
              <DatePicker
                value={to}
                onChange={(next) => setTo(next)}
                placeholder="To"
                allowClear
                inputReadOnly
                style={{ width: "100%" }}
              />
            </div>
          )}
        </div>
      )}

      {filtered.length === 0 ? (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={
            settled.length === 0
              ? "No entries yet. Add the first one with Money In or Money Out."
              : "Nothing matches those filters."
          }
        />
      ) : (
        <>
          <div className="activity-table">
            <Table<EntryRecord>
              rowKey="id"
              dataSource={filtered}
              pagination={filtered.length > 20 ? { pageSize: 20 } : false}
              size="middle"
              scroll={{ x: 560 }}
              columns={[
                {
                  title: "Date",
                  dataIndex: "entry_date",
                  width: 110,
                  render: (value: string) => formatFullDay(value),
                },
                {
                  title: "Who",
                  render: (_: unknown, entry: EntryRecord) =>
                    personName(entry.person_id) ??
                    (entry.transfer_pot_id ? "Between jars" : "Unknown"),
                },
                {
                  title: "Note",
                  dataIndex: "note",
                  ellipsis: true,
                  render: (value: string | null, entry: EntryRecord) => (
                    <Space size={6}>
                      {entry.recurring_entry_id && (
                        <Tooltip title="Added by a repeat">
                          <Repeat size={12} style={{ opacity: 0.6 }} />
                        </Tooltip>
                      )}
                      <span>{value || ""}</span>
                    </Space>
                  ),
                },
                {
                  title: "Amount",
                  dataIndex: "amount",
                  align: "right",
                  width: 140,
                  render: (amount: number, entry: EntryRecord) => {
                    const isIn = entry.direction === "in";
                    return (
                      <span
                        className="number-tabular font-bold"
                        style={{
                          color: isIn ? "var(--color-money-in)" : "var(--color-money-out)",
                        }}
                      >
                        {isIn ? "+" : "−"}
                        {formatCurrency(data.pot.currency_symbol, amount)}
                      </span>
                    );
                  },
                },
                ...(canEdit
                  ? [
                      {
                        title: "",
                        width: 88,
                        render: (_: unknown, entry: EntryRecord) => (
                          <Space size={0}>
                            {!entry.transfer_pot_id && (
                              <Button
                                type="text"
                                shape="circle"
                                size="small"
                                aria-label="Edit entry"
                                onClick={() => setEditing(entry)}
                                icon={<Pencil size={14} />}
                              />
                            )}
                            <Button
                              type="text"
                              shape="circle"
                              size="small"
                              danger
                              aria-label="Remove entry"
                              onClick={() => setDeleting(entry)}
                              icon={<Trash2 size={14} />}
                            />
                          </Space>
                        ),
                      },
                    ]
                  : []),
              ]}
            />
          </div>

          <div className="activity-list">
            {groups.map((group) => (
              <section key={group.date} className="mb-4">
                <Typography.Text
                  type="secondary"
                  className="mb-2 block text-xs font-bold uppercase tracking-widest"
                >
                  {formatHeadingDay(group.date)}
                </Typography.Text>
                <div className="space-y-2">
                  {group.items.map((entry) => (
                    <EntryRow
                      key={entry.id}
                      entry={entry}
                      people={data.people}
                      currencySymbol={data.pot.currency_symbol}
                      canEdit={canEdit}
                      onEdit={() => setEditing(entry)}
                      onDelete={() => setDeleting(entry)}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        </>
      )}

      {data.children.length > 0 && filtered.length > 0 && (
        <Typography.Text type="secondary" className="block text-xs">
          This jar's own entries. Anything in a sub-jar shows up inside that jar; it still counts
          towards the totals.
        </Typography.Text>
      )}

      <EntryEditModal
        entry={editing}
        people={data.people}
        currencySymbol={data.pot.currency_symbol}
        onClose={() => setEditing(null)}
        onSave={(values) => mutations.updateEntry.mutate(values)}
      />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Remove this entry?"
        description="It comes out of the jar's history. There's no undo."
        confirmLabel="Remove it"
        destructive
        pending={mutations.deleteEntry.isPending}
        onConfirm={() => {
          if (!deleting) return;
          mutations.deleteEntry.mutate(deleting.id);
          setDeleting(null);
        }}
      />
    </div>
  );
}
