import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import type { Dayjs } from "dayjs";
import { DatePicker, Input, Segmented, Select } from "antd";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { EntryEditModal } from "@/components/EntryEditModal";
import { EntryRow } from "@/components/EntryRow";
import { useJarSection } from "@/hooks/use-pot-data";
import { usePotMutations } from "@/hooks/use-pot-mutations";
import { formatHeadingDay, settledEntries, type EntryRecord } from "@/lib/jar-format";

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

  return (
    <div>
      {settled.length > 0 && (
        <>
          <div className="activity-tools">
            <Segmented
              value={direction}
              onChange={(value) => setDirection(value as "all" | "in" | "out")}
              options={[
                { label: "All", value: "all" },
                { label: "In", value: "in" },
                { label: "Out", value: "out" },
              ]}
            />
            <button
              type="button"
              className="tape-narrow activity-dates-toggle"
              onClick={() => setNarrow((n) => !n)}
            >
              {narrow ? "Hide dates" : "Dates"}
            </button>
          </div>
          <div
            className={
              narrow ? "activity-extra activity-filters is-open" : "activity-extra activity-filters"
            }
          >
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
            <DatePicker
              value={from}
              onChange={(next) => setFrom(next)}
              placeholder="From"
              allowClear
              inputReadOnly
            />
            <DatePicker
              value={to}
              onChange={(next) => setTo(next)}
              placeholder="To"
              allowClear
              inputReadOnly
            />
          </div>
        </>
      )}

      {filtered.length === 0 ? (
        settled.length === 0 ? (
          <p className="jar-empty">No entries yet. Drop something in, or take something out.</p>
        ) : (
          <p className="jar-empty">Nothing matches those filters.</p>
        )
      ) : (
        <div className="activity-list">
          {groups.map((group) => (
            <section key={group.date}>
              <h2 className="activity-day">{formatHeadingDay(group.date)}</h2>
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
            </section>
          ))}
        </div>
      )}

      {data.children.length > 0 && filtered.length > 0 && (
        <p className="jar-empty mt-4">
          This jar's own entries. Anything in a sub-jar shows up inside that jar. It still counts
          towards the totals.
        </p>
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
