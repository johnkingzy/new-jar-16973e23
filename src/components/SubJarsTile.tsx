import { useState } from "react";
import { motion } from "framer-motion";
import { ChevronRight, FolderTree, Layers, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatCurrency } from "@/lib/jar-format";
import type { PotNode } from "@/lib/jar-types";

interface SubJarsTileProps {
  children: PotNode[];
  currencySymbol: string;
  /** Money in this jar that hasn't been set aside into a sub-jar yet. */
  unallocated: number;
  canEdit: boolean;
  isOwner: boolean;
  creating: boolean;
  onOpen: (potId: string) => void;
  onCreate: (name: string) => void;
  onDelete: (potId: string) => void;
  onMoveMoney: (potId: string) => void;
}

export function SubJarsTile({
  children,
  currencySymbol,
  unallocated,
  canEdit,
  isOwner,
  creating,
  onOpen,
  onCreate,
  onDelete,
  onMoveMoney,
}: SubJarsTileProps) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");

  const submit = () => {
    const trimmed = name.trim();
    if (!trimmed || creating) return;
    onCreate(trimmed);
    setName("");
    setAdding(false);
  };

  return (
    <div className="glass min-w-0 rounded-[1.75rem] p-4 sm:rounded-[2rem] sm:p-5">
      <div className="mb-3 flex items-center gap-2">
        <FolderTree className="h-4 w-4 text-muted-foreground" />
        <span className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
          Sub-jars
        </span>
        {children.length > 0 && (
          <span className="number-tabular ml-auto text-sm font-bold text-muted-foreground">
            {formatCurrency(currencySymbol, unallocated)} left here
          </span>
        )}
      </div>

      {children.length === 0 && !adding && (
        <p className="mb-3 text-sm text-muted-foreground">
          Split this jar into smaller ones — like Rent, Car insurance or Savings — and move money
          into each.
        </p>
      )}

      <div className="space-y-2">
        {children.map((child) => (
          <motion.div
            key={child.id}
            layout
            className="flex min-w-0 items-center gap-2 rounded-2xl bg-secondary/60 px-3 py-2.5"
          >
            <button
              type="button"
              onClick={() => onOpen(child.id)}
              className="flex min-w-0 flex-1 items-center gap-3 text-left"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-accent text-base">
                🫙
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold leading-tight">{child.name}</span>
                <span className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {child.childCount > 0
                    ? `${child.childCount} inside · ${formatCurrency(currencySymbol, child.rollup)} total`
                    : "No sub-jars"}
                </span>
              </span>
              <span className="number-tabular shrink-0 text-sm font-bold">
                {child.balance < 0 ? "−" : ""}
                {formatCurrency(currencySymbol, child.balance)}
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
            </button>
            {canEdit && (
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label={`Move money into ${child.name}`}
                onClick={() => onMoveMoney(child.id)}
                className="h-8 w-8 shrink-0"
              >
                <Layers className="h-4 w-4" />
              </Button>
            )}
            {isOwner && (
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label={`Delete ${child.name}`}
                onClick={() => onDelete(child.id)}
                className="h-8 w-8 shrink-0 text-destructive"
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            )}
          </motion.div>
        ))}
      </div>

      {isOwner && (
        <div className="mt-3">
          {adding ? (
            <div className="flex min-w-0 gap-2">
              <Input
                autoFocus
                value={name}
                placeholder="Sub-jar name"
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") submit();
                  if (e.key === "Escape") setAdding(false);
                }}
                className="min-w-0 rounded-2xl"
              />
              <Button type="button" onClick={submit} disabled={creating} className="rounded-2xl">
                Add
              </Button>
            </div>
          ) : (
            <Button
              type="button"
              variant="secondary"
              onClick={() => setAdding(true)}
              className="w-full rounded-2xl"
            >
              <Plus className="mr-1 h-4 w-4" />
              New sub-jar
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
