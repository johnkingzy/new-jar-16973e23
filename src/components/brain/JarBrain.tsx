import { useState } from "react";
import type { AuthUser as User } from "@/lib/auth-client";
import { useBrainStatus } from "@/hooks/use-brain";
import type { Person } from "@/lib/pot-types";
import type { PotNode } from "@/lib/jar-types";
import { BrainPanel } from "./BrainPanel";
import { BrainPetButton } from "./Pet";

export function JarBrain({
  token,
  potId,
  jarName,
  currencySymbol,
  people,
  children,
  canEdit,
  canAllocate,
  user,
  authLoading,
}: {
  token: string;
  potId: string | undefined;
  jarName: string;
  currencySymbol: string;
  people: Person[];
  children: PotNode[];
  canEdit: boolean;
  canAllocate: boolean;
  user: User | null;
  authLoading: boolean;
}) {
  const [open, setOpen] = useState(false);
  const signedIn = Boolean(user) && !authLoading;
  const status = useBrainStatus(token, potId, signedIn);

  if (!signedIn || !status.data || status.data.enabled === false) return null;

  return (
    <>
      <BrainPetButton pending={status.data.pendingFacts} onOpen={() => setOpen(true)} />
      <BrainPanel
        open={open}
        onClose={() => setOpen(false)}
        token={token}
        potId={potId}
        jarName={jarName}
        currencySymbol={currencySymbol}
        people={people}
        children={children}
        canEdit={canEdit}
        canAllocate={canAllocate}
        status={status.data}
      />
    </>
  );
}
