import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Clock } from "lucide-react";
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
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="m-0 text-base font-semibold tracking-tight text-foreground">Upcoming</h2>
          <p className="mt-0.5 mb-0 text-xs text-muted-foreground">
            Future-dated entries and repeating schedules.
          </p>
        </div>
        <Link
          to="/p/$token/activity"
          params={{ token }}
          search={(s) => s}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-secondary/60 px-3 text-xs font-medium text-foreground no-underline transition-colors hover:bg-accent"
        >
          <Clock size={13} strokeWidth={1.7} />
          <span>Activity</span>
        </Link>
      </div>

      <div className="machined-card rounded-2xl border border-border bg-card p-4">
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
      </div>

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
