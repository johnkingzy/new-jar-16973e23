import { useState } from "react";
import { Button } from "antd";
import { ChevronRight, Plus, RefreshCw, Trash2 } from "lucide-react";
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

  const maxPositive = Math.max(1, ...children.map((c) => Math.max(0, c.rollup)));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="m-0 text-base font-semibold tracking-tight text-foreground">Sub-jars</h2>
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
        <div className="machined-card rounded-2xl border border-border bg-card px-6 py-12 text-center">
          <p className="m-0 text-sm font-medium text-foreground">No sub-jars yet</p>
          <p className="mt-1 mb-0 text-xs text-muted-foreground">
            Create separate sub-jars for rent, bills, groceries, or savings inside {parentName}.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {children.map((child, idx) => {
            const fillPct =
              child.rollup > 0
                ? Math.max(8, Math.min(100, Math.round((child.rollup / maxPositive) * 100)))
                : 0;
            const barColor =
              idx % 3 === 0 ? "#d5ff40" : idx % 3 === 1 ? "#c595ff" : "#9cf5c8";

            return (
              <div
                key={child.id}
                role="button"
                tabIndex={0}
                onClick={() => onOpen(child.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onOpen(child.id);
                  }
                }}
                className="machined-card group relative flex cursor-pointer flex-col justify-between overflow-hidden rounded-2xl border border-border bg-card p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-foreground/25 hover:bg-accent/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <div className="w-full text-left">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-medium text-foreground">
                      {child.name}
                    </span>
                    <ChevronRight
                      size={15}
                      className="shrink-0 text-muted-foreground/70 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
                    />
                  </div>
                  <div className="number-tabular mt-3 text-2xl font-semibold tracking-tight text-foreground">
                    {child.rollup < 0 ? "−" : ""}
                    {formatCurrency(currencySymbol, child.rollup)}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-muted-foreground/70">
                    {child.childCount > 0
                      ? `${child.childCount} sub-jar${child.childCount === 1 ? "" : "s"}`
                      : "Available"}
                  </div>
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-border pt-3">
                  <span className="font-mono text-[11px] text-muted-foreground/60">
                    {child.rollup > 0 ? "Funded" : child.rollup < 0 ? "Overdrawn" : "Ready"}
                  </span>
                  {isOwner && (
                    <div className="flex items-center gap-1 opacity-60 transition-opacity group-hover:opacity-100">
                      <button
                        type="button"
                        aria-label={`Move ${child.name} out of ${parentName}`}
                        title="Move out as a standalone jar"
                        onClick={(e) => {
                          e.stopPropagation();
                          setPending({ kind: "unlink", jar: child });
                        }}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                      >
                        <RefreshCw size={13} strokeWidth={1.7} />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${child.name}`}
                        title="Delete this sub-jar (recoverable for 30 days)"
                        onClick={(e) => {
                          e.stopPropagation();
                          setPending({ kind: "delete", jar: child });
                        }}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 size={13} strokeWidth={1.7} />
                      </button>
                    </div>
                  )}
                </div>

                {/* Full-bleed 5px Moni accent progress track */}
                <div className="absolute right-0 bottom-0 left-0 h-[5px] bg-foreground/[0.06]">
                  {fillPct > 0 && (
                    <div
                      className="h-full transition-all duration-300"
                      style={{ width: `${fillPct}%`, backgroundColor: barColor }}
                    />
                  )}
                </div>
              </div>
            );
          })}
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
