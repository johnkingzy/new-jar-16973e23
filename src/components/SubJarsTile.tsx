import { useState } from "react";
import { Button } from "antd";
import { ChevronRight, Plus, Trash2, Unlink } from "lucide-react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { SubJarDialog, type SubJarCreateValues } from "@/components/SubJarDialog";
import { formatCurrency } from "@/lib/jar-format";
import type { LinkableJar, PotNode } from "@/lib/jar-types";

interface SubJarsTileProps {
  children: PotNode[];
  currencySymbol: string;
  currency: string;
  parentName: string;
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
}

type PendingAction = { kind: "unlink" | "delete"; jar: PotNode };

export function SubJarsTile({
  children,
  currencySymbol,
  currency,
  parentName,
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
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="m-0 text-base font-medium text-foreground">Sub-jars</h2>
          <p className="mt-0.5 mb-0 text-sm text-muted-foreground">
            Set money aside for specific goals inside {parentName}.
          </p>
        </div>
        {isOwner && (
          <Button type="primary" icon={<Plus size={14} />} onClick={() => setDialogOpen(true)}>
            New sub-jar
          </Button>
        )}
      </div>

      {children.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card px-6 py-12 text-center">
          <p className="m-0 text-base font-medium text-foreground">No sub-jars yet</p>
          <p className="mt-1.5 mb-0 text-sm text-muted-foreground">
            Create separate spaces for rent, groceries, travel, or anything you want to keep
            distinct.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {children.map((child) => (
            <div
              key={child.id}
              className="group flex flex-col justify-between rounded-2xl border border-border bg-card p-5 transition-colors hover:border-foreground/20"
            >
              <button
                type="button"
                onClick={() => onOpen(child.id)}
                className="w-full text-left"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-medium text-foreground">{child.name}</span>
                  <ChevronRight
                    size={15}
                    className="shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                  />
                </div>
                <div className="number-tabular mt-2.5 text-2xl font-semibold text-foreground">
                  {child.rollup < 0 ? "−" : ""}
                  {formatCurrency(currencySymbol, child.rollup)}
                </div>
                <div className="mt-1 text-xs text-muted-foreground">
                  {child.childCount > 0
                    ? `${child.childCount} sub-jar${child.childCount === 1 ? "" : "s"} inside`
                    : "Available"}
                </div>
              </button>

              {isOwner && (
                <div className="mt-4 flex items-center justify-end gap-1 border-t border-border pt-3">
                  <Button
                    type="text"
                    size="small"
                    aria-label={`Move ${child.name} out of ${parentName}`}
                    title="Move out as its own jar"
                    onClick={() => setPending({ kind: "unlink", jar: child })}
                    icon={<Unlink size={14} />}
                  />
                  <Button
                    type="text"
                    size="small"
                    danger
                    aria-label={`Delete ${child.name}`}
                    title="Delete this sub-jar (recoverable for 30 days)"
                    onClick={() => setPending({ kind: "delete", jar: child })}
                    icon={<Trash2 size={14} />}
                  />
                </div>
              )}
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

      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
        title={
          pending?.kind === "delete"
            ? `Delete "${pending.jar.name}"?`
            : `Move "${pending?.jar.name}" out of ${parentName}?`
        }
        description={
          pending?.kind === "delete" ? (
            <>
              This removes the sub-jar, its entries, and the{" "}
              {formatCurrency(currencySymbol, pending.jar.rollup)} it holds. Transfers from{" "}
              {parentName} are returned. Owners can restore it from Settings for 30 days.
            </>
          ) : (
            <>
              {pending?.jar.name} will continue on its own with its entries, people, and links, and
              stop counting toward {parentName}.
            </>
          )
        }
        confirmLabel={pending?.kind === "delete" ? "Delete sub-jar" : "Move out"}
        destructive={pending?.kind === "delete"}
        onConfirm={confirm}
      />
    </div>
  );
}
