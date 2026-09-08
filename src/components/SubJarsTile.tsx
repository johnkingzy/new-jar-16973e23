import { useState } from "react";
import { Button, Card, Empty, Space, Tooltip, Typography } from "antd";
import { ChevronRight, Layers, Plus, Trash2, Unlink } from "lucide-react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { SubJarDialog, type SubJarCreateValues } from "@/components/SubJarDialog";
import { formatCurrency } from "@/lib/jar-format";
import type { LinkableJar, PotNode } from "@/lib/jar-types";

interface SubJarsTileProps {
  children: PotNode[];
  currencySymbol: string;
  /** Currency code of the jar these sub-jars live in — default for new ones. */
  currency: string;
  /** Name of the jar these sub-jars live in. */
  parentName: string;
  /** Money in this jar that hasn't been set aside into a sub-jar yet. */
  unallocated: number;
  canEdit: boolean;
  isOwner: boolean;
  creating: boolean;
  linking: boolean;
  linkable: LinkableJar[];
  linkableLoading: boolean;
  signedIn: boolean;
  onOpen: (potId: string) => void;
  onCreate: (values: SubJarCreateValues) => void;
  onLink: (potId: string) => void;
  onUnlink: (potId: string) => void;
  onDelete: (potId: string) => void;
  onMoveMoney: (potId: string) => void;
}

type PendingAction = { kind: "unlink" | "delete"; jar: PotNode };

export function SubJarsTile({
  children,
  currencySymbol,
  currency,
  parentName,
  unallocated,
  canEdit,
  isOwner,
  creating,
  linking,
  linkable,
  linkableLoading,
  signedIn,
  onOpen,
  onCreate,
  onLink,
  onUnlink,
  onDelete,
  onMoveMoney,
}: SubJarsTileProps) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [pending, setPending] = useState<PendingAction | null>(null);

  const confirm = () => {
    if (!pending) return;
    if (pending.kind === "unlink") onUnlink(pending.jar.id);
    else onDelete(pending.jar.id);
    setPending(null);
  };

  return (
    <Card
      title="Sub-jars"
      size="small"
      extra={
        children.length > 0 ? (
          <Typography.Text type="secondary" className="number-tabular text-xs font-bold">
            {formatCurrency(currencySymbol, unallocated)} loose here
          </Typography.Text>
        ) : undefined
      }
      {...(isOwner
        ? {
            actions: [
              <Button
                key="add"
                type="text"
                block
                icon={<Plus size={16} />}
                onClick={() => setDialogOpen(true)}
              >
                Add a sub-jar
              </Button>,
            ],
          }
        : {})}
    >
      {children.length === 0 ? (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description="Split this jar into smaller ones — Rent, Car insurance, Savings — and move money into each. Whatever is in them still counts towards this jar."
        />
      ) : (
        <div className="space-y-2">
          {children.map((child) => (
            <div
              key={child.id}
              className="flex min-w-0 flex-wrap items-center gap-2 rounded-2xl px-3 py-2.5"
              style={{ background: "var(--color-card)" }}
            >
              <button
                type="button"
                onClick={() => onOpen(child.id)}
                className="flex min-w-0 flex-1 basis-44 items-center gap-3 text-left"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-accent text-base">
                  🫙
                </span>
                <span className="min-w-0 flex-1">
                  <Typography.Text strong className="block truncate">
                    {child.name}
                  </Typography.Text>
                  <Typography.Text type="secondary" className="block text-xs">
                    {child.childCount > 0
                      ? `${child.childCount} inside · ${formatCurrency(currencySymbol, child.rollup)} total`
                      : "No sub-jars"}
                  </Typography.Text>
                </span>
                <span className="number-tabular shrink-0 font-bold">
                  {child.rollup < 0 ? "−" : ""}
                  {formatCurrency(currencySymbol, child.rollup)}
                </span>
                <ChevronRight size={16} style={{ opacity: 0.5 }} />
              </button>

              <Space size={0} className="ml-auto">
                {canEdit && (
                  <Tooltip title={`Move money into ${child.name}`}>
                    <Button
                      type="text"
                      shape="circle"
                      size="small"
                      aria-label={`Move money into ${child.name}`}
                      onClick={() => onMoveMoney(child.id)}
                      icon={<Layers size={15} />}
                    />
                  </Tooltip>
                )}
                {isOwner && (
                  <>
                    <Tooltip title="Take it out — the jar keeps working on its own">
                      <Button
                        type="text"
                        shape="circle"
                        size="small"
                        aria-label={`Unlink ${child.name}`}
                        onClick={() => setPending({ kind: "unlink", jar: child })}
                        icon={<Unlink size={15} />}
                      />
                    </Tooltip>
                    <Tooltip title="Delete this jar and its entries">
                      <Button
                        type="text"
                        shape="circle"
                        size="small"
                        danger
                        aria-label={`Delete ${child.name}`}
                        onClick={() => setPending({ kind: "delete", jar: child })}
                        icon={<Trash2 size={15} />}
                      />
                    </Tooltip>
                  </>
                )}
              </Space>
            </div>
          ))}
        </div>
      )}

      {isOwner && (
        <SubJarDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          parentName={parentName}
          defaultCurrency={currency}
          creating={creating}
          linking={linking}
          linkable={linkable}
          linkableLoading={linkableLoading}
          signedIn={signedIn}
          onCreate={(values) => {
            onCreate(values);
            setDialogOpen(false);
          }}
          onLink={(potId) => {
            onLink(potId);
            setDialogOpen(false);
          }}
        />
      )}

      {/* Both actions remove the jar from this list and only one is recoverable, so
          they get to say which is which before anything happens. */}
      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
        title={
          pending?.kind === "delete"
            ? `Delete "${pending.jar.name}"?`
            : `Take "${pending?.jar.name}" out of ${parentName}?`
        }
        description={
          pending?.kind === "delete" ? (
            <>
              This deletes the jar, everything in it, and the{" "}
              {formatCurrency(currencySymbol, pending.jar.rollup)} it holds. Money that was moved
              into it from {parentName} goes back to {parentName}. There's no undo.
            </>
          ) : (
            <>
              {pending?.jar.name} carries on as its own jar, keeping its entries, people and links.
              It just stops counting towards {parentName}. You can move it back in later.
            </>
          )
        }
        confirmLabel={pending?.kind === "delete" ? "Delete it" : "Take it out"}
        destructive={pending?.kind === "delete"}
        onConfirm={confirm}
      />
    </Card>
  );
}
