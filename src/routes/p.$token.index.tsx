import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { EntryEditModal } from "@/components/EntryEditModal";
import { EntryRow } from "@/components/EntryRow";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { JarVisualization } from "@/components/JarVisualization";
import { JarUpcomingTile } from "@/components/JarUpcomingTile";
import { MiniJar } from "@/components/MiniJar";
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
} from "@/lib/jar-format";

export const Route = createFileRoute("/p/$token/")({
  component: OverviewPage,
});

function OverviewPage() {
  const { data, token, scopeId, canEdit } = useJarSection();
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
  const preview = settled.slice(0, 4);
  const next = commitments.next;
  const person = next ? people.find((p) => p.id === next.personId) : undefined;
  const fillOf = (balance: number) =>
    Math.min(
      100,
      Math.max(
        8,
        totals.balance > 0 ? (Math.max(0, balance) / Math.max(totals.balance, 1)) * 100 : 8,
      ),
    );

  const whisper =
    status === "owe"
      ? next
        ? `Short. Next ${next.direction === "out" ? "out" : "in"} ${formatDay(next.date)}${person ? ` · ${person.name}` : ""}`
        : "Short."
      : next
        ? `Next ${next.direction === "out" ? "out" : "in"} ${formatDay(next.date)}${person ? ` · ${person.name}` : ""}${next.jarName ? ` · ${next.jarName}` : ""}`
        : settled.length === 0
          ? "Empty. Drop something in."
          : null;

  return (
    <div className="overview-page">
      <div className="jar-altar">
        <JarVisualization
          balance={totals.balance}
          status={status}
          currencySymbol={pot.currency_symbol}
        />
        {whisper && <p className="jar-whisper">{whisper}</p>}
        {canEdit && <MoneyPills hands onIn={money.openIn} onOut={money.openOut} />}
      </div>

      {children.length > 0 && (
        <div className="jar-shelf" aria-label="Jars inside">
          {children.map((child) => (
            <Link
              key={child.id}
              to="/p/$token"
              params={{ token }}
              search={(s) => ({ ...s, j: child.id })}
              className="mini-jar-link"
            >
              <MiniJar
                name={child.name}
                amount={formatCurrency(pot.currency_symbol, child.rollup)}
                fill={fillOf(child.rollup)}
              />
            </Link>
          ))}
          <div className="mini-jar-link" aria-hidden>
            <MiniJar
              name="Loose"
              amount={formatCurrency(pot.currency_symbol, own.balance)}
              fill={fillOf(own.balance)}
              muted
            />
          </div>
        </div>
      )}

      <div className="jar-tape">
        {upcoming.length > 0 && (
          <section>
            <div className="tape-label">
              <span>Not in the glass yet</span>
              <Link to="/p/$token/upcoming" params={{ token }} search={(s) => s}>
                All
              </Link>
            </div>
            <JarUpcomingTile
              compact
              items={upcoming}
              commitments={commitments}
              people={people}
              currencySymbol={pot.currency_symbol}
              canEdit={canEdit}
              onEdit={(id) => setEditing(entries.find((e) => e.id === id) ?? null)}
              onDelete={(id) => setDeleting(entries.find((e) => e.id === id) ?? null)}
              onTogglePause={(ruleId, paused) =>
                mutations.setRecurringPaused.mutate({ ruleId, paused })
              }
              onStopRecurring={(ruleId) => mutations.cancelRecurring.mutate(ruleId)}
              onSaveRepeat={(values) => mutations.updateRecurring.mutate(values)}
            />
          </section>
        )}

        <section>
          {preview.length > 0 && (
            <div className="tape-label">
              <span>Already in</span>
              <Link to="/p/$token/activity" params={{ token }} search={(s) => s}>
                All
              </Link>
            </div>
          )}
          {preview.length === 0 && upcoming.length === 0 ? (
            <p className="jar-empty">The jar is empty. Drop something in, or take something out.</p>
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
        </section>
      </div>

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
