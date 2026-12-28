import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { EntryEditModal } from "@/components/EntryEditModal";
import { JarUpcomingTile } from "@/components/JarUpcomingTile";
import { useJarSection } from "@/hooks/use-pot-data";
import { usePotMutations } from "@/hooks/use-pot-mutations";
import { summariseUpcoming, type EntryRecord } from "@/lib/jar-format";

export const Route = createFileRoute("/p/$token/upcoming")({
  component: UpcomingPage,
});

function UpcomingPage() {
  const { data, token, scopeId, canEdit } = useJarSection();
  const [editing, setEditing] = useState<EntryRecord | null>(null);
  const [deleting, setDeleting] = useState<EntryRecord | null>(null);

  const mutations = usePotMutations(token, scopeId, {
    onEntryCreated: () => undefined,
    onEntryUpdated: () => setEditing(null),
    onPersonSaved: () => undefined,
  });

  if (!data) return null;

  const commitments = summariseUpcoming(data.totals.balance, data.upcoming);

  return (
    <>
      <div className="tape-label">
        <h2>Upcoming</h2>
        <Link to="/p/$token/activity" params={{ token }} search={(s) => s}>
          History
        </Link>
      </div>
      <JarUpcomingTile
        items={data.upcoming}
        commitments={commitments}
        people={data.people}
        currencySymbol={data.pot.currency_symbol}
        canEdit={canEdit}
        personRequired={data.settings.person_required || data.permission === "scoped_editor"}
        today={data.today}
        onEdit={(id) => setEditing(data.entries.find((e) => e.id === id) ?? null)}
        onDelete={(id) => setDeleting(data.entries.find((e) => e.id === id) ?? null)}
        onTogglePause={(ruleId, paused) => mutations.setRecurringPaused.mutate({ ruleId, paused })}
        onStopRecurring={(ruleId) => mutations.cancelRecurring.mutate(ruleId)}
        onSaveRepeat={(values) => mutations.updateRecurring.mutate(values)}
      />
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
        description="It comes out of the jar's history. Owners can restore it from Settings for 30 days."
        confirmLabel="Remove it"
        destructive
        pending={mutations.deleteEntry.isPending}
        onConfirm={() => {
          if (!deleting) return;
          mutations.deleteEntry.mutate(deleting.id);
          setDeleting(null);
        }}
      />
    </>
  );
}
