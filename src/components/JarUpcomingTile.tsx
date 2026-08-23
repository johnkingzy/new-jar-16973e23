import { AnimatePresence, motion } from "framer-motion";
import { Clock } from "lucide-react";
import { EntryRow } from "@/components/EntryRow";
import { formatCurrency, type EntryRecord } from "@/lib/jar-format";
import type { Person } from "@/lib/pots.server";

interface JarUpcomingTileProps {
  upcoming: EntryRecord[];
  upcomingNet: number;
  people: Person[];
  currencySymbol: string;
  canEdit: boolean;
  onEdit: (entryId: string) => void;
  onDelete: (entryId: string) => void;
}

export function JarUpcomingTile({
  upcoming,
  upcomingNet,
  people,
  currencySymbol,
  canEdit,
  onEdit,
  onDelete,
}: JarUpcomingTileProps) {
  return (
    <AnimatePresence initial={false}>
      {upcoming.length > 0 && (
        <motion.div
          initial={{ y: 16, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ opacity: 0 }}
          className="glass min-w-0 rounded-[1.75rem] p-4 sm:rounded-[2rem] sm:p-5"
        >
          <div className="mb-3 flex items-center gap-2">
            <Clock className="h-4 w-4 text-muted-foreground" />
            <span className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
              Upcoming
            </span>
            <span className="ml-auto number-tabular text-sm font-bold text-muted-foreground">
              {upcomingNet >= 0 ? "+" : "−"}
              {formatCurrency(currencySymbol, upcomingNet)}
            </span>
          </div>
          <div className="space-y-2">
            {upcoming.map((entry) => (
              <EntryRow
                key={entry.id}
                entry={entry}
                people={people}
                currencySymbol={currencySymbol}
                canEdit={canEdit}
                pending
                onEdit={() => onEdit(entry.id)}
                onDelete={() => onDelete(entry.id)}
              />
            ))}
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            Not counted in the jar yet — they land on their date.
          </p>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
