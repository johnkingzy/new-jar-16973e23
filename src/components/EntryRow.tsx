import { motion } from "framer-motion";
import { Minus, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatCurrency, formatDay, type EntryRecord } from "@/lib/jar-format";
import type { Person } from "@/lib/pots.server";

interface EntryRowProps {
  entry: EntryRecord;
  people: Person[];
  currencySymbol: string;
  canEdit: boolean;
  /** Scheduled for a future date, so not counted in the balance yet. */
  pending?: boolean;
  onEdit: () => void;
  onDelete: () => void;
}

export function EntryRow({
  entry,
  people,
  currencySymbol,
  canEdit,
  pending,
  onEdit,
  onDelete,
}: EntryRowProps) {
  const person = people.find((p) => p.id === entry.person_id);
  const isIn = entry.direction === "in";
  // Money moved between a jar and one of its sub-jars: there's no person on it,
  // and it can only be undone as a pair, so editing is off.
  const isTransfer = Boolean(entry.transfer_pot_id);

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className={`group flex w-full min-w-0 items-center justify-between rounded-2xl bg-card px-3 py-2.5 ${
        pending ? "border border-dashed border-border" : ""
      }`}
    >
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold"
          style={{
            background: isIn ? "var(--color-money-in)" : "var(--color-money-out)",
            color: isIn ? "var(--color-money-in-foreground)" : "var(--color-money-out-foreground)",
          }}
        >
          {isIn ? <Plus className="h-4 w-4" /> : <Minus className="h-4 w-4" />}
        </span>
        <div className="min-w-0">
          <div className="truncate text-sm font-bold">
            {person?.name ?? (isTransfer ? "Between jars" : "Unknown")}
          </div>
          <div className="truncate text-xs text-muted-foreground">
            {pending ? `Scheduled ${formatDay(entry.entry_date)}` : formatDay(entry.entry_date)}
            {entry.note ? ` · ${entry.note}` : ""}
          </div>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1 pl-2 sm:gap-2">
        <div
          className={`number-tabular whitespace-nowrap text-sm font-black ${pending ? "opacity-60" : ""}`}
          style={{ color: isIn ? "var(--color-money-in)" : "var(--color-money-out)" }}
        >
          {isIn ? "+" : "−"}
          {formatCurrency(currencySymbol, entry.amount)}
        </div>
        {canEdit && (
          <div className="flex gap-0.5 opacity-60 transition-opacity group-hover:opacity-100">
            {!isTransfer && (
              <Button size="icon" variant="ghost" onClick={onEdit} className="h-8 w-8 rounded-full">
                <Pencil className="h-3.5 w-3.5" />
              </Button>
            )}
            <Button
              size="icon"
              variant="ghost"
              onClick={onDelete}
              className="h-8 w-8 rounded-full text-destructive"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        )}
      </div>
    </motion.div>
  );
}
