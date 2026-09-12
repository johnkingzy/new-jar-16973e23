import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { EntryEditModal } from "@/components/EntryEditModal";
import { EntryRow } from "@/components/EntryRow";
import { SubJarRow } from "@/components/SubJarRow";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { JarVisualization } from "@/components/JarVisualization";
import { JarUpcomingTile } from "@/components/JarUpcomingTile";
import { MoneyPills } from "@/components/JarDock";
import { useMoneyActions } from "@/lib/jar-actions";
import { useJarSection } from "@/hooks/use-pot-data";
import { usePotMutations } from "@/hooks/use-pot-mutations";
import {
  computeStatus,
  formatDay,
  settledEntries,
  summariseUpcoming,
  type EntryRecord,
} from "@/lib/jar-format";

export const Route = createFileRoute("/p/$token/")({
  component: OverviewPage,
});

function OverviewPage() {
  const { data, token, scopeId, canEdit, openJar } = useJarSection();
  const money = useMoneyActions();
  const [editing, setEditing] = useState<EntryRecord | null>(null);
  const [deleting, setDeleting] = useState<EntryRecord | null>(null);

  const mutations = usePotMutations(token, scopeId, {
    onEntryCreated: () => undefined,
    onEntryUpdated: () => setEditing(null),
    onPersonSaved: () => undefined,
  });

  if (!data) return null;

  const { pot, people, entries, upcoming, totals, children } = data;
  const commitments = summariseUpcoming(totals.balance, upcoming);
  const status = computeStatus(totals.balance, commitments);
  const settled = settledEntries(entries);
  const preview = settled.slice(0, 4);
  const next = commitments.next;
  const person = next ? people.find((p) => p.id === next.personId) : undefined;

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

      <div className="jar-tape">
        {children.length > 0 && (
          <section>
            <div className="tape-label">
              <span>Inside</span>
              <Link to="/p/$token/jars" params={{ token }} search={(s) => s}>
                All
              </Link>
            </div>
            <div className="space-y-2">
              {children.map((child) => (
                <SubJarRow
                  key={child.id}
                  jar={child}
                  currencySymbol={pot.currency_symbol}
                  canEdit={canEdit}
                  onOpen={() => openJar(child.id)}
                  onIn={() => money.openIn(child.id)}
                  onOut={() => money.openOut(child.id)}
                />
              ))}
            </div>
          </section>
        )}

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

        {preview.length > 0 && (
          <section>
            <div className="tape-label">
              <span>Already in</span>
              <Link to="/p/$token/activity" params={{ token }} search={(s) => s}>
                All
              </Link>
            </div>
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
          </section>
        )}
        {preview.length === 0 && upcoming.length === 0 && children.length === 0 && (
          <p className="jar-empty">The jar is empty. Drop something in, or take something out.</p>
        )}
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
