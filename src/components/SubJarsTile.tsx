import { useState } from "react";
import { Button } from "antd";
import { Plus, Trash2, Unlink } from "lucide-react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { MiniJar } from "@/components/MiniJar";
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
    <div className="people-page">
      {isOwner && (
        <Button
          type="primary"
          size="large"
          icon={<Plus size={16} />}
          onClick={() => setDialogOpen(true)}
        >
          Start a jar
        </Button>
      )}

      {children.length === 0 ? (
        <p className="jar-empty mt-8">
          Nothing in here yet. Rent, a trip, anything that should have its own glass.
        </p>
      ) : (
        <ul className="paper-list">
          {children.map((child) => (
            <li key={child.id} className="inside-row">
              <button type="button" className="inside-open" onClick={() => onOpen(child.id)}>
                <MiniJar
                  bare
                  name={child.name}
                  amount=""
                  fill={child.rollup > 0 ? 62 : 12}
                  muted={child.rollup <= 0}
                />
                <span className="min-w-0">
                  <span className="paper-row-name">{child.name}</span>
                  <span className="paper-row-meta">
                    {child.childCount > 0 ? `${child.childCount} inside` : "Its own in and out"}
                  </span>
                </span>
              </button>
              <span className="ledger-amt number-tabular">
                {child.rollup < 0 ? "−" : ""}
                {formatCurrency(currencySymbol, child.rollup)}
              </span>
              {isOwner && (
                <span className="inside-actions">
                  <Button
                    type="text"
                    aria-label={`Take ${child.name} out of ${parentName}`}
                    title="Take it out. The jar keeps working on its own."
                    onClick={() => setPending({ kind: "unlink", jar: child })}
                    icon={<Unlink size={16} />}
                  />
                  <Button
                    type="text"
                    danger
                    aria-label={`Delete ${child.name}`}
                    title="Delete this jar and its entries"
                    onClick={() => setPending({ kind: "delete", jar: child })}
                    icon={<Trash2 size={16} />}
                  />
                </span>
              )}
            </li>
          ))}
        </ul>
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
    </div>
  );
}
