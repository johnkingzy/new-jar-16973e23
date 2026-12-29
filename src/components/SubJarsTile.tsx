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
  /** Currency code of the jar these sub-jars live in. Default for new ones. */
  currency: string;
  /** Name of the jar these sub-jars live in. */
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
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="m-0 text-sm font-semibold text-foreground">Sub-jars</h2>
          <p className="mt-0.5 mb-0 text-xs text-muted-foreground">
            Dedicated sub-accounts nested under {parentName}.
          </p>
        </div>
        {isOwner && (
          <Button
            type="primary"
            size="small"
            icon={<Plus size={14} />}
            onClick={() => setDialogOpen(true)}
          >
            New sub-jar
          </Button>
        )}
      </div>

      {children.length === 0 ? (
        <div className="rounded-lg border border-border bg-card px-6 py-10 text-center">
          <p className="m-0 text-sm font-medium text-foreground">No sub-jars yet</p>
          <p className="mt-1 mb-0 text-xs text-muted-foreground">
            Create sub-jars for rent, groceries, travel, or any ring-fenced category.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {children.map((child) => (
            <div
              key={child.id}
              className="group flex flex-col justify-between rounded-lg border border-border bg-card p-4 transition-colors hover:border-foreground/25"
            >
              <button
                type="button"
                onClick={() => onOpen(child.id)}
                className="w-full text-left"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-medium text-foreground">{child.name}</span>
                  <ChevronRight
                    size={14}
                    className="shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                  />
                </div>
                <div className="number-tabular mt-2 text-xl font-semibold text-foreground">
                  {child.rollup < 0 ? "−" : ""}
                  {formatCurrency(currencySymbol, child.rollup)}
                </div>
                <div className="mt-1 text-xs text-muted-foreground">
                  {child.childCount > 0
                    ? `${child.childCount} nested sub-jar${child.childCount === 1 ? "" : "s"}`
                    : "Standalone sub-account"}
                </div>
              </button>

              {isOwner && (
                <div className="mt-3 flex items-center justify-end gap-1 border-t border-border pt-2.5">
                  <Button
                    type="text"
                    size="small"
                    aria-label={`Unlink ${child.name} from ${parentName}`}
                    title="Unlink from parent (keeps the jar standalone)"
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
            : `Unlink "${pending?.jar.name}" from ${parentName}?`
        }
        description={
          pending?.kind === "delete" ? (
            <>
              This soft-deletes the sub-jar, its entries, and the{" "}
              {formatCurrency(currencySymbol, pending.jar.rollup)} it holds. Transfers from{" "}
              {parentName} are returned. Owners can restore it from Settings for 30 days.
            </>
          ) : (
            <>
              {pending?.jar.name} will continue as an independent jar with its own entries, people,
              and links, and stop rolling up into {parentName}.
            </>
          )
        }
        confirmLabel={pending?.kind === "delete" ? "Delete sub-jar" : "Unlink"}
        destructive={pending?.kind === "delete"}
        onConfirm={confirm}
      />
    </div>
  );
}
