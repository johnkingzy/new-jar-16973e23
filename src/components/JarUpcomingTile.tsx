import { useState } from "react";
import { Pause, Pencil, Play, Trash2 } from "lucide-react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { NoteExcerpt } from "@/components/EntryRow";
import { RepeatEditModal, type RepeatEditValues } from "@/components/RepeatEditModal";
import { RowActions } from "@/components/RowActions";
import { formatCurrency, formatHeadingDay, type Commitments } from "@/lib/jar-format";
import type { UpcomingItem } from "@/lib/jar-types";
import { FREQUENCY_BADGE, isRecurrenceFrequency } from "@/lib/recurrence";
import type { Person } from "@/lib/pot-types";

interface JarUpcomingTileProps {
  items: UpcomingItem[];
  commitments: Commitments;
  people: Person[];
  currencySymbol: string;
  canEdit: boolean;
  personRequired?: boolean | undefined;
  today?: string | undefined;
  onEdit: (entryId: string) => void;
  onDelete: (entryId: string) => void;
  onTogglePause: (ruleId: string, paused: boolean) => void;
  onStopRecurring: (ruleId: string) => void;
  onSaveRepeat: (values: RepeatEditValues) => void;
  /** The projected line. Off when the list is only a slice of what's ahead. */
  showVerdict?: boolean;
  /** The note that these rows are not in the jar yet. */
  showNote?: boolean;
}

function groupByDate(items: UpcomingItem[]) {
  const groups: { date: string; items: UpcomingItem[] }[] = [];
  for (const item of items) {
    const last = groups[groups.length - 1];
    if (last && last.date === item.date) last.items.push(item);
    else groups.push({ date: item.date, items: [item] });
  }
  return groups;
}

export function JarUpcomingTile({
  items,
  commitments,
  people,
  currencySymbol,
  canEdit,
  personRequired = true,
  today,
  onEdit,
  onDelete,
  onTogglePause,
  onStopRecurring,
  onSaveRepeat,
  showVerdict = true,
  showNote = true,
}: JarUpcomingTileProps) {
  const [stopping, setStopping] = useState<UpcomingItem | null>(null);
  const [editingRepeat, setEditingRepeat] = useState<UpcomingItem | null>(null);
  const groups = groupByDate(items);

  const verdict =
    items.length === 0
      ? null
      : commitments.shortfall > 0
        ? `Short ${formatCurrency(currencySymbol, commitments.shortfall)} once these land.`
        : `After these land, the jar is at ${formatCurrency(currencySymbol, commitments.projectedBalance)}.`;

  return (
    <>
      {items.length === 0 ? (
        <p className="jar-empty">
          Nothing dated ahead. A future entry, or a repeat, shows up here.
        </p>
      ) : (
        <div className="coming-list">
          {showVerdict && verdict && <p className="coming-verdict">{verdict}</p>}
          {groups.map((group) => (
            <section key={group.date}>
              <h2 className="activity-day">{formatHeadingDay(group.date)}</h2>
              {group.items.map((item) => {
                const person = people.find((p) => p.id === item.personId);
                const isIn = item.direction === "in";
                const when = item.frequency
                  ? item.paused
                    ? `${FREQUENCY_BADGE[item.frequency]}, paused`
                    : FREQUENCY_BADGE[item.frequency]
                  : "Once";

                return (
                  <div key={item.key} className="jar-row" data-paused={item.paused || undefined}>
                    <span className="jar-tick" data-dir={item.direction} />
                    <div className="jar-row-body">
                      <span className="jar-row-title">
                        {person?.name ?? (item.isTransfer ? "Between jars" : "Someone")}
                      </span>
                      <span className="jar-row-note">
                        {when}
                        {item.jarName ? ` · in ${item.jarName}` : ""}
                      </span>
                      {item.note?.trim() && <NoteExcerpt note={item.note.trim()} />}
                    </div>
                    <div className="jar-row-side">
                      <span className="ledger-amt number-tabular" data-dir={item.direction}>
                        {isIn ? "+" : "−"}
                        {formatCurrency(currencySymbol, item.amount)}
                      </span>
                      {canEdit && !item.jarName && (
                        <RowActions
                          actions={
                            item.kind === "recurring" && item.ruleId
                              ? [
                                  {
                                    key: "edit",
                                    label: "Edit",
                                    icon: <Pencil size={14} />,
                                    onClick: () => setEditingRepeat(item),
                                  },
                                  {
                                    key: "pause",
                                    label: item.paused ? "Resume" : "Pause",
                                    icon: item.paused ? <Play size={14} /> : <Pause size={14} />,
                                    onClick: () => onTogglePause(item.ruleId!, !item.paused),
                                  },
                                  {
                                    key: "stop",
                                    label: "Stop",
                                    icon: <Trash2 size={14} />,
                                    danger: true,
                                    onClick: () => setStopping(item),
                                  },
                                ]
                              : item.kind === "entry" && item.entryId
                                ? [
                                    ...(!item.isTransfer
                                      ? [
                                          {
                                            key: "edit",
                                            label: "Edit",
                                            icon: <Pencil size={14} />,
                                            onClick: () => onEdit(item.entryId!),
                                          },
                                        ]
                                      : []),
                                    {
                                      key: "remove",
                                      label: "Remove",
                                      icon: <Trash2 size={14} />,
                                      danger: true,
                                      onClick: () => onDelete(item.entryId!),
                                    },
                                  ]
                                : []
                          }
                        />
                      )}
                    </div>
                  </div>
                );
              })}
            </section>
          ))}
          {showNote && (
            <p className="jar-empty">
              Upcoming items aren't in the balance yet. Each one is added on its date. Repeats show
              only their next date.
            </p>
          )}
        </div>
      )}

      {editingRepeat?.ruleId && isRecurrenceFrequency(editingRepeat.frequency) && (
        <RepeatEditModal
          open
          ruleId={editingRepeat.ruleId}
          direction={editingRepeat.direction}
          amount={editingRepeat.amount}
          personId={editingRepeat.personId}
          nextDate={editingRepeat.date}
          note={editingRepeat.note}
          frequency={editingRepeat.frequency}
          endDate={null}
          people={people}
          currencySymbol={currencySymbol}
          personRequired={personRequired}
          today={today}
          onClose={() => setEditingRepeat(null)}
          onSave={(values) => {
            onSaveRepeat(values);
            setEditingRepeat(null);
          }}
        />
      )}

      <ConfirmDialog
        open={stopping !== null}
        onOpenChange={(open) => !open && setStopping(null)}
        title="Stop this repeat?"
        description={
          <>
            Future {stopping?.direction === "in" ? "deposits" : "expenses"} of{" "}
            {formatCurrency(currencySymbol, stopping?.amount ?? 0)} won't run automatically. Past
            payments in Activity stay. Owners can restore the repeat from Settings for 30 days.
            Pause it instead if you only want a break.
          </>
        }
        confirmLabel="Stop repeat"
        destructive
        onConfirm={() => {
          if (stopping?.ruleId) onStopRecurring(stopping.ruleId);
          setStopping(null);
        }}
      />
    </>
  );
}
