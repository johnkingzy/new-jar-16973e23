import { useState } from "react";
import { Tag, Typography } from "antd";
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
    <div className="jar-row-note">
      {shown}
      {long && (
        <button type="button" className="jar-row-more" onClick={() => setOpen((v) => !v)}>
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
  // Money moved between a jar and one of its sub-jars: there's no person on it, and
  // it can only be undone as a pair, so editing is off.
  const isTransfer = Boolean(entry.transfer_pot_id);
  const fromRepeat = Boolean(entry.recurring_entry_id);
  const note = entry.note?.trim() ?? "";

  const tone = isTransfer ? "transfer" : isIn ? "in" : "out";

  return (
    <div className="jar-row" data-tone={tone}>
      <div className="jar-row-main">
        <span className="jar-row-avatar" data-tone={tone} aria-hidden>
          {isTransfer ? (
            <ArrowLeftRight size={16} strokeWidth={2.2} />
          ) : isIn ? (
            <ArrowDownLeft size={17} strokeWidth={2.3} />
          ) : (
            <ArrowUpRight size={17} strokeWidth={2.3} />
          )}
        </span>
        <div className="jar-row-body">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="jar-row-title">
              {person?.name ?? (isTransfer ? "Between jars" : "Unknown")}
            </span>
            {fromRepeat && <span className="jar-row-pill">Repeats</span>}
          </div>
          <Typography.Text type="secondary" className="block text-sm">
            {formatFullDay(entry.entry_date)}
          </Typography.Text>
          {note && <NoteExcerpt note={note} />}
        </div>
      </div>

      <div className="jar-row-side">
        <span
          className="number-tabular whitespace-nowrap font-bold"
          style={{ color: isIn ? "var(--color-money-in)" : "var(--color-money-out)" }}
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

/** Transfers can only be undone as a pair, so they say so instead of offering edit. */
export function TransferHint() {
  return (
    <Tag color="default" style={{ marginInlineEnd: 0 }}>
      Between jars
    </Tag>
  );
}
