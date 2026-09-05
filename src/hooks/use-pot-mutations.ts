import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  allocateToSubJar,
  createSubJar,
  deleteSubJar,
  renameSubJar,
  createEntry,
  createShareLink,
  deleteEntry,
  revokeShareLink,
  updateEntry,
  updatePotSettings,
  upsertPerson,
} from "@/lib/pots.functions";
import type { PersonDraft, PotSettingsDraft, ShareLinkDraft } from "@/lib/jar-types";

type EntryValues = {
  direction: "in" | "out";
  amount: number;
  personId: string;
  entryDate: string;
  note?: string | undefined;
};

type EntryEdit = {
  id: string;
  direction?: "in" | "out" | undefined;
  amount?: number | undefined;
  personId?: string | undefined;
  entryDate?: string | undefined;
  note?: string | undefined;
};

type AllocationValues = {
  toPotId: string;
  amount: number;
  entryDate: string;
  note?: string | undefined;
};

type Callbacks = {
  onEntryCreated: () => void;
  onEntryUpdated: () => void;
  onPersonSaved: () => void;
  onSubJarCreated?: (potId: string) => void;
  onAllocated?: () => void;
};

/**
 * Every write for a single jar. They all invalidate the same query and surface
 * errors as toasts, so keeping them together stops the route from being mostly
 * mutation boilerplate.
 */
export function usePotMutations(token: string, potId: string | undefined, callbacks: Callbacks) {
  const queryClient = useQueryClient();
  const scope = potId ? { potId } : {};

  const createEntryFn = useServerFn(createEntry);
  const updateEntryFn = useServerFn(updateEntry);
  const deleteEntryFn = useServerFn(deleteEntry);
  const upsertPersonFn = useServerFn(upsertPerson);
  const createShareLinkFn = useServerFn(createShareLink);
  const revokeShareLinkFn = useServerFn(revokeShareLink);
  const updatePotSettingsFn = useServerFn(updatePotSettings);
  const createSubJarFn = useServerFn(createSubJar);
  const renameSubJarFn = useServerFn(renameSubJar);
  const deleteSubJarFn = useServerFn(deleteSubJar);
  const allocateFn = useServerFn(allocateToSubJar);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["pot", token] });
  const onError = (err: Error) => toast.error(err.message);

  // Amounts are entered as major units but stored as integer minor units.
  const createEntryMutation = useMutation({
    mutationFn: (values: EntryValues) =>
      createEntryFn({
        data: { token, ...scope, ...values, amount: Math.round(values.amount * 100) },
      }),
    onSuccess: () => {
      invalidate();
      callbacks.onEntryCreated();
      toast.success("Entry added");
    },
    onError,
  });

  const updateEntryMutation = useMutation({
    mutationFn: (values: EntryEdit) =>
      updateEntryFn({
        data: {
          token,
          ...scope,
          entryId: values.id,
          ...values,
          ...(values.amount !== undefined ? { amount: Math.round(values.amount * 100) } : {}),
        },
      }),
    onSuccess: () => {
      invalidate();
      callbacks.onEntryUpdated();
      toast.success("Entry updated");
    },
    onError,
  });

  const deleteEntryMutation = useMutation({
    mutationFn: (entryId: string) => deleteEntryFn({ data: { token, ...scope, entryId } }),
    onSuccess: () => {
      invalidate();
      toast.success("Entry removed");
    },
    onError,
  });

  const upsertPersonMutation = useMutation({
    mutationFn: (values: PersonDraft) => upsertPersonFn({ data: { token, ...values } }),
    onSuccess: () => {
      invalidate();
      toast.success("Person saved");
      callbacks.onPersonSaved();
    },
    onError,
  });

  const createShareLinkMutation = useMutation({
    mutationFn: (values: ShareLinkDraft) => createShareLinkFn({ data: { token, ...values } }),
    onSuccess: () => {
      invalidate();
      toast.success("Share link created");
    },
    onError,
  });

  const revokeShareLinkMutation = useMutation({
    mutationFn: (linkId: string) => revokeShareLinkFn({ data: { token, linkId } }),
    onSuccess: () => {
      invalidate();
      toast.success("Link revoked");
    },
    onError,
  });

  const updateSettingsMutation = useMutation({
    mutationFn: (values: PotSettingsDraft) => updatePotSettingsFn({ data: { token, ...scope, ...values } }),
    onSuccess: () => {
      invalidate();
      toast.success("Settings saved");
    },
    onError,
  });

  const createSubJarMutation = useMutation({
    mutationFn: (name: string) => createSubJarFn({ data: { token, ...scope, name } }),
    onSuccess: (pot) => {
      invalidate();
      toast.success("Sub-jar added");
      callbacks.onSubJarCreated?.(pot.id);
    },
    onError,
  });

  const renameSubJarMutation = useMutation({
    mutationFn: (values: { potId: string; name: string }) =>
      renameSubJarFn({ data: { token, ...values } }),
    onSuccess: () => {
      invalidate();
      toast.success("Jar renamed");
    },
    onError,
  });

  const deleteSubJarMutation = useMutation({
    mutationFn: (id: string) => deleteSubJarFn({ data: { token, potId: id } }),
    onSuccess: () => {
      invalidate();
      toast.success("Sub-jar removed");
    },
    onError,
  });

  const allocateMutation = useMutation({
    mutationFn: (values: AllocationValues) =>
      allocateFn({
        data: {
          token,
          ...(potId ? { fromPotId: potId } : {}),
          ...values,
          amount: Math.round(values.amount * 100),
        },
      }),
    onSuccess: () => {
      invalidate();
      toast.success("Money moved");
      callbacks.onAllocated?.();
    },
    onError,
  });

  return {
    createSubJar: createSubJarMutation,
    renameSubJar: renameSubJarMutation,
    deleteSubJar: deleteSubJarMutation,
    allocate: allocateMutation,
    createEntry: createEntryMutation,
    updateEntry: updateEntryMutation,
    deleteEntry: deleteEntryMutation,
    upsertPerson: upsertPersonMutation,
    createShareLink: createShareLinkMutation,
    revokeShareLink: revokeShareLinkMutation,
    updateSettings: updateSettingsMutation,
  };
}
