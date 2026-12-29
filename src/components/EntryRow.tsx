import { useState } from "react";
import { Tag } from "antd";
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Pencil, Trash2 } from "lucide-react";
import { RowActions } from "@/components/RowActions";
import { formatCurrency, formatFullDay, type EntryRecord } from "@/lib/jar-format";
import type { Person } from "@/lib/pot-types";

const NOTE_EXCERPT = 90;

export function NoteExcerpt({ note }: { note: string }) {
  const [open, setOpen] = useState(false);
  const long = note.length > NOTE_EXCERPT;
  const shown = !long || open ? note : `${note.slice(0, NOTE_EXCERPT).trimEnd()}…`;
  return (
    <div className="mt-1 text-sm leading-relaxed text-muted-foreground">
      {shown}
      {long && (
        <button
          type="button"
          className="ml-1.5 font-semibold text-foreground underline-offset-4 hover:underline"
          onClick={() => setOpen((v) => !v)}
        >
          {open ? "Show less" : "Show more"}
        </button>
      )}
    </div>
  );
}

interface EntryRowProps {
  entry: EntryRecord;
  people: Person[];
  currencySymbol: string;
  canEdit: boolean;
  onEdit: () => void;
  onDelete: () => void;
}

export function EntryRow({
  entry,
  people,
  currencySymbol,
  canEdit,
  onEdit,
  onDelete,
}: EntryRowProps) {
  const person = people.find((p) => p.id === entry.person_id);
  const isIn = entry.direction === "in";
  const isTransfer = Boolean(entry.transfer_pot_id);
  const fromRepeat = Boolean(entry.recurring_entry_id);
  const note = entry.note?.trim() ?? "";

  const iconBg = isTransfer
    ? "rgb(197 149 255 / 16%)"
    : isIn
      ? "rgb(134 239 172 / 14%)"
      : "var(--color-secondary)";
  const iconColor = isTransfer
    ? "var(--moni-lavender)"
    : isIn
      ? "var(--color-money-in)"
      : "var(--color-foreground)";

  return (
    <div className="group flex items-center justify-between gap-4 border-b border-border/60 px-5 py-4 transition-colors last:border-b-0 hover:bg-accent/55">
      <div className="flex min-w-0 flex-1 items-start gap-3.5">
        <span
          aria-hidden
          style={{ background: iconBg, color: iconColor }}
          className="mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
        >
          {isTransfer ? (
            <ArrowLeftRight size={17} strokeWidth={2} />
          ) : isIn ? (
            <ArrowDownLeft size={18} strokeWidth={2.2} />
          ) : (
            <ArrowUpRight size={18} strokeWidth={2.2} />
          )}
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="truncate text-[15px] font-semibold text-foreground">
              {person?.name ?? (isTransfer ? "Between jars" : note || "Entry")}
            </span>
            {fromRepeat && (
              <span className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                Repeats
              </span>
            )}
          </div>
          <div className="mt-0.5 text-sm text-muted-foreground">
            {formatFullDay(entry.entry_date)}
          </div>
          {note && person?.name && <NoteExcerpt note={note} />}
          {note && !person?.name && isTransfer && <NoteExcerpt note={note} />}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2.5">
        <span
          className="number-tabular whitespace-nowrap text-base font-bold"
          style={{ color: isIn ? "var(--color-money-in)" : "var(--color-foreground)" }}
        >
          {isIn ? "+" : "−"}
          {formatCurrency(currencySymbol, entry.amount)}
        </span>
        {canEdit && (
          <RowActions
            actions={[
              ...(!isTransfer
                ? [
                    {
                      key: "edit",
                      label: "Edit",
                      icon: <Pencil size={14} />,
                      onClick: onEdit,
                    },
                  ]
                : []),
              {
                key: "remove",
                label: "Remove",
                icon: <Trash2 size={14} />,
                danger: true,
                onClick: onDelete,
              },
            ]}
          />
        )}
      </div>
    </div>
  );
}

export function TransferHint() {
  return (
    <Tag color="default" style={{ marginInlineEnd: 0 }}>
      Between jars
    </Tag>
  );
}
