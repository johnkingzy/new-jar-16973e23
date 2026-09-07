import { Button, Tag, Tooltip, Typography } from "antd";
import { Minus, Pencil, Plus, Repeat, Trash2 } from "lucide-react";
import { formatCurrency, formatDay, type EntryRecord } from "@/lib/jar-format";
import type { Person } from "@/lib/pots.server";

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

  return (
    <div
      className="group flex w-full min-w-0 items-center justify-between gap-3 rounded-2xl px-3 py-2.5"
      style={{ background: "var(--color-card)" }}
    >
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
          style={{
            background: isIn ? "var(--color-money-in)" : "var(--color-money-out)",
            color: isIn ? "var(--color-money-in-foreground)" : "var(--color-money-out-foreground)",
          }}
        >
          {isIn ? <Plus size={16} /> : <Minus size={16} />}
        </span>
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-1.5">
            <Typography.Text strong className="truncate">
              {person?.name ?? (isTransfer ? "Between jars" : "Unknown")}
            </Typography.Text>
            {fromRepeat && (
              <Tooltip title="Added by a repeat">
                <Repeat size={12} style={{ opacity: 0.6 }} />
              </Tooltip>
            )}
          </div>
          <Typography.Text type="secondary" className="block truncate text-xs">
            {formatDay(entry.entry_date)}
            {entry.note ? ` · ${entry.note}` : ""}
          </Typography.Text>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <span
          className="number-tabular whitespace-nowrap font-bold"
          style={{ color: isIn ? "var(--color-money-in)" : "var(--color-money-out)" }}
        >
          {isIn ? "+" : "−"}
          {formatCurrency(currencySymbol, entry.amount)}
        </span>
        {canEdit && (
          <div className="flex gap-0.5 opacity-50 transition-opacity group-hover:opacity-100">
            {!isTransfer && (
              <Button
                type="text"
                shape="circle"
                size="small"
                aria-label="Edit entry"
                onClick={onEdit}
                icon={<Pencil size={14} />}
              />
            )}
            <Button
              type="text"
              shape="circle"
              size="small"
              danger
              aria-label="Remove entry"
              onClick={onDelete}
              icon={<Trash2 size={14} />}
            />
          </div>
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
