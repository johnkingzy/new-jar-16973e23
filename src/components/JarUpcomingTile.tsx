import { useState } from "react";
import { Card, Empty, Tag, Typography } from "antd";
import { Minus, Pause, Pencil, Play, Plus, Repeat, Trash2 } from "lucide-react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { NoteExcerpt } from "@/components/EntryRow";
import { RepeatEditModal, type RepeatEditValues } from "@/components/RepeatEditModal";
import { RowActions } from "@/components/RowActions";
import { formatCurrency, formatFullDay, type Commitments } from "@/lib/jar-format";
import type { UpcomingItem } from "@/lib/jar-types";
import { FREQUENCY_BADGE, isRecurrenceFrequency } from "@/lib/recurrence";
import type { Person } from "@/lib/pots.server";

interface JarUpcomingTileProps {
  items: UpcomingItem[];
  commitments: Commitments;
  people: Person[];
  currencySymbol: string;
  canEdit: boolean;
  /** Trim the list and drop the footnote, for the overview. */
  compact?: boolean;
  onEdit: (entryId: string) => void;
  onDelete: (entryId: string) => void;
  onTogglePause: (ruleId: string, paused: boolean) => void;
  onStopRecurring: (ruleId: string) => void;
  onSaveRepeat: (values: RepeatEditValues) => void;
}

export function JarUpcomingTile({
  items,
  commitments,
  people,
  currencySymbol,
  canEdit,
  compact = false,
  onEdit,
  onDelete,
  onTogglePause,
  onStopRecurring,
  onSaveRepeat,
}: JarUpcomingTileProps) {
  const [stopping, setStopping] = useState<UpcomingItem | null>(null);
  const [editingRepeat, setEditingRepeat] = useState<UpcomingItem | null>(null);
  const shown = compact ? items.slice(0, 3) : items;

  const list =
    items.length === 0 ? (
      compact ? null : (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description="Nothing scheduled. Future-dated entries and repeats show up here."
        />
      )
    ) : (
      <div className="space-y-2">
        {shown.map((item) => {
          const person = people.find((p) => p.id === item.personId);
          const isIn = item.direction === "in";
          const money = isIn ? "var(--color-money-in)" : "var(--color-money-out)";

          return (
            <div
              key={item.key}
              className="jar-row"
              style={{
                border: "1px dashed var(--color-border)",
                opacity: item.paused ? 0.65 : 1,
              }}
            >
              <div className="jar-row-main">
                <span
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
                  style={{
                    background: money,
                    color: isIn
                      ? "var(--color-money-in-foreground)"
                      : "var(--color-money-out-foreground)",
                  }}
                >
                  {item.kind === "recurring" ? (
                    <Repeat size={16} />
                  ) : isIn ? (
                    <Plus size={16} />
                  ) : (
                    <Minus size={16} />
                  )}
                </span>
                <div className="jar-row-body">
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <span className="jar-row-title">
                      {person?.name ?? (item.isTransfer ? "Between jars" : "Unknown")}
                    </span>
                    {item.frequency && (
                      <Tag
                        color={item.paused ? "default" : "processing"}
                        style={{ marginInlineEnd: 0 }}
                      >
                        {item.paused ? "Paused" : FREQUENCY_BADGE[item.frequency]}
                      </Tag>
                    )}
                  </div>
                  <Typography.Text type="secondary" className="block text-xs">
                    {item.paused ? "Paused" : `Due ${formatFullDay(item.date)}`}
                    {item.jarName ? ` · in ${item.jarName}` : ""}
                  </Typography.Text>
                  {item.note?.trim() && <NoteExcerpt note={item.note.trim()} />}
                </div>
              </div>

              <div className="jar-row-side">
                <span
                  className="number-tabular whitespace-nowrap font-bold"
                  style={{ color: money }}
                >
                  {isIn ? "+" : "−"}
                  {formatCurrency(currencySymbol, item.amount)}
                </span>

                {/* Sub-jar items are read-only here: they belong to that jar, and
                        it's one tap away. */}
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

        {!compact && (
          <Typography.Text type="secondary" className="block pt-1 text-xs">
            Not counted in the jar yet — each one lands on its date. Repeats show the next one only.
          </Typography.Text>
        )}
      </div>
    );

  return (
    <>
      {compact ? (
        list
      ) : (
        <Card
          title="Upcoming"
          size="small"
          extra={
            items.length > 0 && (
              <Typography.Text type="secondary" className="number-tabular font-bold">
                {commitments.net >= 0 ? "+" : "−"}
                {formatCurrency(currencySymbol, commitments.net)}
              </Typography.Text>
            )
          }
        >
          {list}
        </Card>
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
            No more {formatCurrency(currencySymbol, stopping?.amount ?? 0)} will be added
            automatically. Payments it has already made stay in the jar's history — pause it instead
            if you only want a break.
          </>
        }
        confirmLabel="Stop it"
        destructive
        onConfirm={() => {
          if (stopping?.ruleId) onStopRecurring(stopping.ruleId);
          setStopping(null);
        }}
      />
    </>
  );
}
