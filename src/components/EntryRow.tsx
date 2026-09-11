import { useState } from "react";
import { Tag, Tooltip, Typography } from "antd";
import { Minus, Pencil, Plus, Repeat, Trash2 } from "lucide-react";
import { RowActions } from "@/components/RowActions";
import { formatCurrency, formatFullDay, type EntryRecord } from "@/lib/jar-format";
import type { Person } from "@/lib/pots.server";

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

  return (
    <div className="jar-row">
      <div className="jar-row-main">
        <span
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
          style={{
            background: isIn ? "var(--color-money-in)" : "var(--color-money-out)",
            color: isIn ? "var(--color-money-in-foreground)" : "var(--color-money-out-foreground)",
          }}
        >
          {isIn ? <Plus size={16} /> : <Minus size={16} />}
        </span>
        <div className="jar-row-body">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="jar-row-title">
              {person?.name ?? (isTransfer ? "Between jars" : "Unknown")}
            </span>
            {fromRepeat && (
              <Tooltip title="Added by a repeat">
                <Repeat size={12} className="shrink-0" style={{ opacity: 0.6 }} />
              </Tooltip>
            )}
          </div>
          <Typography.Text type="secondary" className="block text-xs">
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
