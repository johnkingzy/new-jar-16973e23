import { useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import dayjs, { type Dayjs } from "dayjs";
import { DatePicker, Input, Select } from "antd";
import { Minus, Plus, Search } from "lucide-react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { EntryEditModal } from "@/components/EntryEditModal";
import { EntryRow } from "@/components/EntryRow";
import { JarUpcomingTile } from "@/components/JarUpcomingTile";
import { useJarSection } from "@/hooks/use-pot-data";
import { usePotMutations } from "@/hooks/use-pot-mutations";
import { useMoneyActions } from "@/lib/jar-actions";
import {
  formatCurrency,
  formatHeadingDay,
  settledEntries,
  summariseUpcoming,
  type EntryRecord,
} from "@/lib/jar-format";

const UPCOMING_PREVIEW = 4;

type ActivitySearch = {
  dir?: "in" | "out";
  person?: string;
  from?: string;
  to?: string;
};

export const Route = createFileRoute("/p/$token/activity")({
  validateSearch: (search: Record<string, unknown>): ActivitySearch => {
    const next: ActivitySearch = {};
    if (search["dir"] === "in" || search["dir"] === "out") next.dir = search["dir"];
    if (typeof search["person"] === "string" && search["person"]) next.person = search["person"];
    if (typeof search["from"] === "string" && /^\d{4}-\d{2}-\d{2}$/.test(search["from"])) {
      next.from = search["from"];
    }
    if (typeof search["to"] === "string" && /^\d{4}-\d{2}-\d{2}$/.test(search["to"])) {
      next.to = search["to"];
    }
    return next;
  },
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

function signedAmount(symbol: string, value: number) {
  const text = formatCurrency(symbol, value);
  return value < 0 ? `−${text}` : text;
}

function FlowSummary({ inn, out, symbol }: { inn: number; out: number; symbol: string }) {
  const left = inn - out;
  return (
    <div className="moni-lime-surface rounded-2xl px-5 py-4">
      <div className="grid grid-cols-3 gap-4">
        <div>
          <span className="block text-xs font-semibold uppercase tracking-wide text-[#0c0d0b]/70">
            ↓ Put in
          </span>
          <strong className="number-tabular mt-1 block text-lg font-extrabold text-[#0c0d0b]">
            +{formatCurrency(symbol, inn)}
          </strong>
        </div>
        <div>
          <span className="block text-xs font-semibold uppercase tracking-wide text-[#0c0d0b]/70">
            ↑ Spent
          </span>
          <strong className="number-tabular mt-1 block text-lg font-extrabold text-[#0c0d0b]">
            −{formatCurrency(symbol, out)}
          </strong>
        </div>
        <div>
          <span className="block text-xs font-semibold uppercase tracking-wide text-[#0c0d0b]/70">
            Net
          </span>
          <strong className="number-tabular mt-1 block text-lg font-extrabold text-[#0c0d0b]">
            {signedAmount(symbol, left)}
          </strong>
        </div>
      </div>
    </div>
  );
}

const DIRECTIONS = [
  { label: "All", value: "all" },
  { label: "Money in", value: "in" },
  { label: "Expenses", value: "out" },
] as const;

function ActivityPage() {
  const { data, token, scopeId, canEdit } = useJarSection();
  const money = useMoneyActions();
  const search = Route.useSearch();
  const navigate = useNavigate({ from: "/p/$token/activity" });
  const [editing, setEditing] = useState<EntryRecord | null>(null);
  const [deleting, setDeleting] = useState<EntryRecord | null>(null);
  const [query, setQuery] = useState("");

  const personId = search.person ?? "all";
  const direction = search.dir ?? "all";
  const range: [Dayjs | null, Dayjs | null] | null =
    search.from || search.to
      ? [search.from ? dayjs(search.from) : null, search.to ? dayjs(search.to) : null]
      : null;

  const setPersonId = (nextPerson: string) => {
    void navigate({
      replace: true,
      search: (prev) => {
        const next = { ...prev };
        if (nextPerson === "all") delete next.person;
        else next.person = nextPerson;
        return next;
      },
    });
  };

  const setDirection = (nextDir: "all" | "in" | "out") => {
    void navigate({
      replace: true,
      search: (prev) => {
        const next = { ...prev };
        if (nextDir === "all") delete next.dir;
        else next.dir = nextDir;
        return next;
      },
    });
  };

  const setRange = (nextRange: [Dayjs | null, Dayjs | null] | null) => {
    void navigate({
      replace: true,
      search: (prev) => {
        const next = { ...prev };
        const from = nextRange?.[0]?.format("YYYY-MM-DD");
        const to = nextRange?.[1]?.format("YYYY-MM-DD");
        if (from) next.from = from;
        else delete next.from;
        if (to) next.to = to;
        else delete next.to;
        return next;
      },
    });
  };

  const mutations = usePotMutations(token, scopeId, {
    onEntryCreated: () => undefined,
    onEntryUpdated: () => setEditing(null),
    onPersonSaved: () => undefined,
  });

  const settled = useMemo(() => (data ? settledEntries(data.entries, data.today) : []), [data]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const fromDay = range?.[0]?.format("YYYY-MM-DD");
    const toDay = range?.[1]?.format("YYYY-MM-DD");
    return settled.filter((entry) => {
      if (personId !== "all" && entry.person_id !== personId) return false;
      if (direction !== "all" && entry.direction !== direction) return false;
      if (fromDay && entry.entry_date < fromDay) return false;
      if (toDay && entry.entry_date > toDay) return false;
      if (needle && !(entry.note ?? "").toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [settled, personId, direction, range, query]);

  const groups = useMemo(() => groupByDate(filtered), [filtered]);
  const flow = useMemo(() => {
    let inn = 0;
    let out = 0;
    for (const entry of filtered) {
      if (entry.direction === "in") inn += entry.amount;
      else out += entry.amount;
    }
    return { inn, out };
  }, [filtered]);

  if (!data) return null;

  const upcoming = data.upcoming;
  const preview = upcoming.slice(0, UPCOMING_PREVIEW);
  const showPerson = data.people.length >= 2;
  const commitments = summariseUpcoming(data.totals.balance, data.upcoming);
  const hasFilters =
    personId !== "all" ||
    direction !== "all" ||
    Boolean(range?.[0] || range?.[1]) ||
    Boolean(query.trim());

  return (
    <div className="space-y-6">
      {preview.length > 0 && (
        <section
          aria-label="Coming up"
          className="machined-card overflow-hidden rounded-2xl border border-border bg-card"
        >
          <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
            <h2 className="m-0 text-sm font-medium text-foreground">Coming up</h2>
            {upcoming.length > UPCOMING_PREVIEW && (
              <Link
                to="/p/$token/upcoming"
                params={{ token }}
                search={(s) => s}
                className="text-xs font-medium text-muted-foreground no-underline hover:text-foreground"
              >
                See all {upcoming.length}
              </Link>
            )}
          </div>
          <div className="p-2">
            <JarUpcomingTile
              items={preview}
              commitments={commitments}
              people={data.people}
              currencySymbol={data.pot.currency_symbol}
              canEdit={canEdit}
              personRequired={data.settings.person_required || data.permission === "scoped_editor"}
              today={data.today}
              showVerdict={upcoming.length <= UPCOMING_PREVIEW}
              showNote={false}
              onEdit={(id) => setEditing(data.entries.find((e) => e.id === id) ?? null)}
              onDelete={(id) => setDeleting(data.entries.find((e) => e.id === id) ?? null)}
              onTogglePause={(ruleId, paused) =>
                mutations.setRecurringPaused.mutate({ ruleId, paused })
              }
              onStopRecurring={(ruleId) => mutations.cancelRecurring.mutate(ruleId)}
              onSaveRepeat={(values) => mutations.updateRecurring.mutate(values)}
            />
          </div>
        </section>
      )}

      {settled.length > 0 && (
        <div className="space-y-3">
          {hasFilters && (
            <FlowSummary inn={flow.inn} out={flow.out} symbol={data.pot.currency_symbol} />
          )}

          <div className="history-find">
            <div className="history-search">
              <Input
                allowClear
                aria-label="Search notes"
                placeholder="Search notes…"
                prefix={<Search size={14} className="text-muted-foreground" aria-hidden />}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <div className="find-pills" role="group" aria-label="Direction">
              {DIRECTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className="find-pill"
                  data-on={direction === option.value || undefined}
                  aria-pressed={direction === option.value}
                  onClick={() => setDirection(option.value)}
                >
                  {option.label}
                </button>
              ))}
            </div>
            {showPerson && (
              <div className="history-person">
                <Select
                  value={personId}
                  aria-label="Person"
                  onChange={setPersonId}
                  options={[
                    { value: "all", label: "Everyone" },
                    ...data.people.map((p) => ({ value: p.id, label: p.name })),
                  ]}
                />
              </div>
            )}
            <div className="history-dates" role="group" aria-label="Dates">
              <DatePicker.RangePicker
                value={range}
                onChange={(next) => setRange(next)}
                placeholder={["From", "To"]}
                allowClear
                inputReadOnly
              />
            </div>
          </div>
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="machined-card rounded-2xl border border-border bg-card px-6 py-10 text-center">
          {/* Tactile fading skeleton ledger preview */}
          <div className="mx-auto mb-6 max-w-sm space-y-2.5" aria-hidden>
            {[0.55, 0.32, 0.16].map((opacity, idx) => (
              <div
                key={idx}
                style={{ opacity }}
                className="flex items-center justify-between rounded-lg border border-border bg-secondary/40 px-3.5 py-2.5"
              >
                <div className="flex items-center gap-2.5">
                  <span className="h-6 w-6 rounded-md bg-foreground/10" />
                  <div className="space-y-1.5 text-left">
                    <div className="h-2.5 w-24 rounded bg-foreground/15" />
                    <div className="h-2 w-14 rounded bg-foreground/10" />
                  </div>
                </div>
                <div className="h-2.5 w-14 rounded bg-foreground/15" />
              </div>
            ))}
          </div>

          <p className="m-0 text-sm font-semibold text-foreground">
            {settled.length === 0 ? "No activity yet" : "Nothing matches your filters"}
          </p>
          <p className="mt-1 mb-5 text-xs text-muted-foreground">
            {settled.length === 0
              ? "Add money or log an expense to get started."
              : "Try clearing one of your filters to see more entries."}
          </p>

          {settled.length === 0 && canEdit && (
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => money.openIn()}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-secondary/70 px-3 text-xs font-medium text-foreground transition-colors hover:bg-accent"
              >
                <Plus size={13} />
                <span>Add money</span>
              </button>
              <button
                type="button"
                onClick={() => money.openOut()}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90"
              >
                <Minus size={13} />
                <span>Log expense</span>
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="machined-card overflow-hidden rounded-2xl border border-border bg-card">
          {groups.map((group) => (
            <section key={group.date}>
              <h2 className="m-0 border-b border-border bg-secondary/35 px-5 py-2 font-mono text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                {formatHeadingDay(group.date)}
              </h2>
              <div>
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
      )}

      {data.children.length > 0 && filtered.length > 0 && (
        <p className="m-0 text-xs text-muted-foreground">
          Showing entries for {data.pot.name}. Sub-jar activity lives inside each sub-jar and is
          included in your available balance.
        </p>
      )}

      <EntryEditModal
        entry={editing}
        people={data.people}
        currencySymbol={data.pot.currency_symbol}
        personRequired={data.settings.person_required || data.permission === "scoped_editor"}
        today={data.today}
        onClose={() => setEditing(null)}
        onSave={(values) => mutations.updateEntry.mutate(values)}
      />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Remove this entry?"
        description="It comes out of this jar's activity. Owners can restore it from Settings for 30 days."
        confirmLabel="Remove"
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
