import { motion } from "framer-motion";
import { Users } from "lucide-react";
import { EntryRow } from "@/components/EntryRow";
import type { EntryRecord } from "@/lib/jar-format";
import type { Person } from "@/lib/pots.server";

interface JarActivityTileProps {
  settled: EntryRecord[];
  people: Person[];
  currencySymbol: string;
  canEdit: boolean;
  /** Only owners get the shortcut into the people manager. */
  showPeopleLink: boolean;
  onOpenPeople: () => void;
  onEdit: (entryId: string) => void;
  onDelete: (entryId: string) => void;
}

export function JarActivityTile({
  settled,
  people,
  currencySymbol,
  canEdit,
  showPeopleLink,
  onOpenPeople,
  onEdit,
  onDelete,
}: JarActivityTileProps) {
  return (
    <motion.div
      initial={{ y: 16, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ delay: 0.1 }}
      className="glass min-w-0 rounded-[1.75rem] p-4 sm:rounded-[2rem] sm:p-5"
    >
      <div className="mb-3 flex items-center justify-between">
        <span className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
          Activity
        </span>
        {showPeopleLink && (
          <button
            onClick={onOpenPeople}
            className="flex items-center gap-1 text-xs font-bold text-primary"
          >
            <Users className="h-3.5 w-3.5" />
            People
          </button>
        )}
      </div>
      <div className="space-y-2">
        {settled.length === 0 && (
          <p className="py-6 text-center text-sm text-muted-foreground">
            No entries yet. Add the first one!
          </p>
        )}
        {settled.map((entry) => (
          <EntryRow
            key={entry.id}
            entry={entry}
            people={people}
            currencySymbol={currencySymbol}
            canEdit={canEdit}
            onEdit={() => onEdit(entry.id)}
            onDelete={() => onDelete(entry.id)}
          />
        ))}
      </div>
    </motion.div>
  );
}
