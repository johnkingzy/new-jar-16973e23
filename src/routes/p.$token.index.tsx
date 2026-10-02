import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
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
} from "@/lib/jar-format";

export const Route = createFileRoute("/p/$token/")({
  component: OverviewPage,
});

function OverviewPage() {
  const { data, token, scopeId, canEdit, isOwner } = useJarSection();
  const money = useMoneyActions();
  const [editing, setEditing] = useState<EntryRecord | null>(null);
  const [deleting, setDeleting] = useState<EntryRecord | null>(null);

  const mutations = usePotMutations(token, scopeId, {
    onEntryCreated: () => undefined,
    onEntryUpdated: () => setEditing(null),
    onPersonSaved: () => undefined,
  });

  if (!data) return null;

  const { pot, people, entries, upcoming, totals, children, links } = data;
  const commitments = summariseUpcoming(totals.balance, upcoming);
  const status = computeStatus(totals.balance, commitments);
  const settled = settledEntries(entries);
  const last = settled[0];
  const next = commitments.next;
  const person = next ? people.find((p) => p.id === next.personId) : undefined;
  const livePeople = people.filter((p) => !p.archived);
  const handedOut = links.some((link) => !link.revoked && link.role !== "owner");
  const unshared = isOwner && !handedOut;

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

  const balanceLabel = `${totals.balance < 0 ? "−" : ""}${formatCurrency(pot.currency_symbol, totals.balance)}`;

  return (
    <div className="overview-page">
      <div className="jar-altar">
        <h1 className="jar-verdict">{whisper ?? pot.name}</h1>
        <p className="jar-balance number-tabular">{balanceLabel}</p>
        <div className="jar-altar-jar">
          <JarVisualization
            balance={totals.balance}
            status={status}
            currencySymbol={pot.currency_symbol}
            showReadout={false}
          />
        </div>
        {canEdit && <MoneyPills hands onIn={money.openIn} onOut={money.openOut} />}
      </div>

      <div className="jar-reading">
        {livePeople.length === 0 && isOwner && (
          <Link className="jar-next" to="/p/$token/people" params={{ token }} search={(s) => s}>
            <div>
              <p className="jar-next-kicker">First</p>
              <h2>Who shares this?</h2>
              <p>Every drop in is from someone. Every take out is for someone.</p>
            </div>
            <span className="jar-next-go">Add a person</span>
          </Link>
        )}

        {livePeople.length > 0 && unshared && (
          <Link className="jar-next" to="/p/$token/share" params={{ token }} search={(s) => s}>
            <div>
              <p className="jar-next-kicker">Send</p>
              <h2>Hand them the link.</h2>
              <p>They open the same glass. You choose what they can change.</p>
            </div>
            <span className="jar-next-go">Share</span>
          </Link>
        )}

        {next && (
          <Link className="jar-next" to="/p/$token/upcoming" params={{ token }} search={(s) => s}>
            <div>
              <p className="jar-next-kicker">Next</p>
              <h2>
                {person?.name ?? "Someone"}
                {" · "}
                {formatDay(next.date)}
              </h2>
              <p>
                {next.note?.trim() ||
                  (next.direction === "out" ? "Leaving the jar." : "Coming into the jar.")}
                {next.jarName ? ` · ${next.jarName}` : ""}
              </p>
            </div>
            <span className="jar-next-amt number-tabular" data-dir={next.direction}>
              {next.direction === "out" ? "−" : "+"}
              {formatCurrency(pot.currency_symbol, next.amount)}
            </span>
          </Link>
        )}

        {children.length > 0 && (
          <Link className="jar-next" to="/p/$token/jars" params={{ token }} search={(s) => s}>
            <div>
              <p className="jar-next-kicker">Inside</p>
              <h2>
                {children.length === 1 ? children[0]!.name : `${children.length} jars in this one`}
              </h2>
              <p>Open one to see its own glass.</p>
            </div>
            <span className="jar-next-go">Open</span>
          </Link>
        )}

        {last && (
          <section className="jar-last">
            <div className="tape-label">
              <span>Last</span>
              <Link to="/p/$token/activity" params={{ token }} search={(s) => s}>
                History
              </Link>
            </div>
            <EntryRow
              entry={last}
              people={people}
              currencySymbol={pot.currency_symbol}
              canEdit={canEdit}
              onEdit={() => setEditing(last)}
              onDelete={() => setDeleting(last)}
            />
          </section>
        )}

        {!last && !next && children.length === 0 && livePeople.length > 0 && (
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
