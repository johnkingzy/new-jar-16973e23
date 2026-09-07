import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Grid } from "antd";
import { EntryEditModal } from "@/components/EntryEditModal";
import { EntryRow } from "@/components/EntryRow";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { JarVisualization } from "@/components/JarVisualization";
import { MoneyPills } from "@/components/JarDock";
import { useMoneyActions } from "@/lib/jar-actions";
import { useJarSection } from "@/hooks/use-pot-data";
import { usePotMutations } from "@/hooks/use-pot-mutations";
import {
  computeStatus,
  formatCurrency,
  formatDay,
  settledEntries,
  summariseUpcoming,
  type EntryRecord,
  type JarStatus,
} from "@/lib/jar-format";

export const Route = createFileRoute("/p/$token/")({
  component: OverviewPage,
});

const STATUS_COPY: Record<JarStatus, string> = {
  funded: "Covered",
  low: "Running low",
  owe: "Short",
};

function OverviewPage() {
  const { data, token, scopeId, canEdit } = useJarSection();
  const screens = Grid.useBreakpoint();
  const isDesktop = Boolean(screens.lg);
  const money = useMoneyActions();
  const [editing, setEditing] = useState<EntryRecord | null>(null);
  const [deleting, setDeleting] = useState<EntryRecord | null>(null);

  const mutations = usePotMutations(token, scopeId, {
    onEntryCreated: () => undefined,
    onEntryUpdated: () => setEditing(null),
    onPersonSaved: () => undefined,
  });

  if (!data) return null;

  const { pot, people, entries, upcoming, totals, own, children } = data;
  const commitments = summariseUpcoming(totals.balance, upcoming);
  const status = computeStatus(totals.balance, commitments);
  const settled = settledEntries(entries);
  const preview = settled.slice(0, 3);
  const next = commitments.next;
  const person = next ? people.find((p) => p.id === next.personId) : undefined;

  return (
    <div>
      <div className="flex flex-col items-center pt-2 text-center">
        <JarVisualization
          balance={totals.balance}
          status={status}
          currencySymbol={pot.currency_symbol}
        />

        <div className="balance-hero mt-2">
          {formatCurrency(pot.currency_symbol, totals.balance)}
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
          <span className="status-chip" data-tone={status}>
            {STATUS_COPY[status]}
          </span>
          {next && (
            <span className="text-sm text-muted-foreground">
              Next {next.direction === "out" ? "out" : "in"} {formatDay(next.date)}
              {person ? ` · ${person.name}` : next.jarName ? ` · ${next.jarName}` : ""}
            </span>
          )}
        </div>

        {canEdit && isDesktop && (
          <div className="mx-auto mt-6 w-full max-w-sm">
            <MoneyPills onIn={money.openIn} onOut={money.openOut} />
          </div>
        )}
      </div>

      {children.length > 0 && (
        <div className="mt-10">
          <div className="mb-3 flex items-end justify-between">
            <div className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
              Inside
            </div>
            <Link
              to="/p/$token/jars"
              params={{ token }}
              search={(s) => s}
              className="text-xs font-bold text-primary"
            >
              All
            </Link>
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {children.map((child) => (
              <Link
                key={child.id}
                to="/p/$token"
                params={{ token }}
                search={(s) => ({ ...s, j: child.id })}
                className="panel min-w-[9.5rem] shrink-0 !px-4 !py-3 text-left"
              >
                <div className="truncate text-sm font-bold">{child.name}</div>
                <div className="number-tabular mt-1 text-lg font-bold">
                  {formatCurrency(pot.currency_symbol, child.rollup)}
                </div>
              </Link>
            ))}
            <div className="panel min-w-[9.5rem] shrink-0 !px-4 !py-3">
              <div className="text-sm text-muted-foreground">Loose here</div>
              <div className="number-tabular mt-1 text-lg font-bold">
                {formatCurrency(pot.currency_symbol, own.balance)}
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="mt-10">
        <div className="mb-3 flex items-end justify-between">
          <div className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
            Lately
          </div>
          <Link
            to="/p/$token/activity"
            params={{ token }}
            search={(s) => s}
            className="text-xs font-bold text-primary"
          >
            All
          </Link>
        </div>
        {preview.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Empty jar. Put something in, or take something out.
          </p>
        ) : (
          <div className="space-y-2">
            {preview.map((entry) => (
              <EntryRow
                key={entry.id}
                entry={entry}
                people={people}
                currencySymbol={pot.currency_symbol}
                canEdit={canEdit}
                onEdit={() => setEditing(entry)}
                onDelete={() => setDeleting(entry)}
              />
            ))}
          </div>
        )}
      </div>

      {upcoming.length > 0 && (
        <div className="mt-8 text-center">
          <Link
            to="/p/$token/upcoming"
            params={{ token }}
            search={(s) => s}
            className="text-sm font-bold text-primary"
          >
            {upcoming.length} coming up
          </Link>
        </div>
      )}

      <EntryEditModal
        entry={editing}
        people={people}
        currencySymbol={pot.currency_symbol}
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
