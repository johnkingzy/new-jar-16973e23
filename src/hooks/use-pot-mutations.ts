import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useNotify } from "@/hooks/use-notify";
import { toMinorUnits } from "@/lib/jar-totals";
import {
  cancelRecurring,
  createSubJar,
  deleteSubJar,
  linkSubJar,
  unlinkSubJar,
  renameSubJar,
  allocateToSubJar,
  createEntry,
  createShareLink,
  deleteEntry,
  revokeShareLink,
  setRecurringPaused,
  updateEntry,
  updateRecurring,
  updatePotSettings,
  upsertPerson,
  deletePerson,
  restoreDeleteGroup,
} from "@/lib/pots.functions";
import type {
  PersonDraft,
  PotSettingsDraft,
  RecurrenceDraft,
  ShareLinkDraft,
} from "@/lib/jar-types";

type EntryValues = {
  direction: "in" | "out";
  amount: number;
  personId?: string | null | undefined;
  entryDate: string;
  note?: string | undefined;
  recurrence?: RecurrenceDraft | undefined;
  /** File into this direct child (a move, not new money). */
  potId?: string | undefined;
  /** Create a direct child and file the amount into it. */
  newSubJarName?: string | undefined;
};

type EntryEdit = {
  id: string;
  direction?: "in" | "out" | undefined;
  amount?: number | undefined;
  personId?: string | null | undefined;
  entryDate?: string | undefined;
  note?: string | undefined;
  recurrence?: RecurrenceDraft | undefined;
};

type Callbacks = {
  onEntryCreated: () => void;
  onEntryUpdated: () => void;
  onPersonSaved: () => void;
  onSubJarCreated?: (potId: string) => void;
};

/**
 * Every write for a single jar. They all invalidate the same query and surface
 * errors as toasts, so keeping them together stops the route from being mostly
 * mutation boilerplate.
 */
export function usePotMutations(token: string, potId: string | undefined, callbacks: Callbacks) {
  const queryClient = useQueryClient();
  const notify = useNotify();
  const scope = potId ? { potId } : {};

  const createEntryFn = useServerFn(createEntry);
  const allocateFn = useServerFn(allocateToSubJar);
  const updateEntryFn = useServerFn(updateEntry);
  const deleteEntryFn = useServerFn(deleteEntry);
  const upsertPersonFn = useServerFn(upsertPerson);
  const deletePersonFn = useServerFn(deletePerson);
  const createShareLinkFn = useServerFn(createShareLink);
  const revokeShareLinkFn = useServerFn(revokeShareLink);
  const updatePotSettingsFn = useServerFn(updatePotSettings);
  const setRecurringPausedFn = useServerFn(setRecurringPaused);
  const cancelRecurringFn = useServerFn(cancelRecurring);
  const updateRecurringFn = useServerFn(updateRecurring);
  const createSubJarFn = useServerFn(createSubJar);
  const linkSubJarFn = useServerFn(linkSubJar);
  const unlinkSubJarFn = useServerFn(unlinkSubJar);
  const renameSubJarFn = useServerFn(renameSubJar);
  const deleteSubJarFn = useServerFn(deleteSubJar);
  const restoreDeleteGroupFn = useServerFn(restoreDeleteGroup);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["pot", token] });
    void queryClient.invalidateQueries({ queryKey: ["pot-deleted", token] });
    void queryClient.invalidateQueries({ queryKey: ["pot-audit", token] });
    void queryClient.invalidateQueries({ queryKey: ["pot-planning", token] });
  };
  const onError = (err: Error) => notify.fail(err.message);

  // Amounts are entered as major units but stored as integer minor units.
  const createEntryMutation = useMutation<
    { jarName?: string | null | undefined; recurring?: boolean | undefined },
    Error,
    EntryValues
  >({
    mutationFn: async (values: EntryValues) => {
      const { potId: childPotId, newSubJarName, amount, personId, ...rest } = values;
      const minor = toMinorUnits(amount);
      if (childPotId || newSubJarName) {
        return allocateFn({
          data: {
            token,
            ...(potId ? { fromPotId: potId } : {}),
            direction: values.direction,
            amount: minor,
            entryDate: values.entryDate,
            ...(values.note ? { note: values.note } : {}),
            ...(childPotId ? { toPotId: childPotId } : {}),
            ...(newSubJarName ? { newSubJarName } : {}),
          },
        });
      }
      return createEntryFn({
        data: {
          token,
          ...scope,
          ...rest,
          ...(personId ? { personId } : {}),
          amount: minor,
        },
      });
    },
    onSuccess: (result, values) => {
      invalidate();
      callbacks.onEntryCreated();
      notify.ok(
        result.recurring
          ? "Repeat set up"
          : result.jarName
            ? values.direction === "out"
              ? `Pulled back from ${result.jarName}`
              : `Filed into ${result.jarName}`
            : "Entry added",
      );
    },
    onError,
  });

  const setRecurringPausedMutation = useMutation({
    mutationFn: (values: { ruleId: string; paused: boolean }) =>
      setRecurringPausedFn({ data: { token, ...values } }),
    onSuccess: (_result, values) => {
      invalidate();
      notify.ok(values.paused ? "Repeat paused" : "Repeat resumed");
    },
    onError,
  });

  const cancelRecurringMutation = useMutation({
    mutationFn: (ruleId: string) => cancelRecurringFn({ data: { token, ruleId } }),
    onSuccess: () => {
      invalidate();
      notify.ok("Repeat stopped — past payments are untouched");
    },
    onError,
  });

  const updateRecurringMutation = useMutation({
    mutationFn: (values: {
      ruleId: string;
      amount: number;
      personId?: string | null | undefined;
      entryDate: string;
      note: string;
      frequency: RecurrenceDraft["frequency"];
      endDate?: string | undefined;
    }) =>
      updateRecurringFn({
        data: {
          token,
          ruleId: values.ruleId,
          amount: toMinorUnits(values.amount),
          ...(values.personId !== undefined ? { personId: values.personId } : {}),
          nextDate: values.entryDate,
          frequency: values.frequency,
          note: values.note,
          ...(values.endDate ? { endDate: values.endDate } : {}),
        },
      }),
    onSuccess: () => {
      invalidate();
      notify.ok("Repeat updated");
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
          ...(values.direction ? { direction: values.direction } : {}),
          ...(values.amount !== undefined ? { amount: toMinorUnits(values.amount) } : {}),
          ...(values.personId !== undefined ? { personId: values.personId } : {}),
          ...(values.entryDate ? { entryDate: values.entryDate } : {}),
          ...(values.note !== undefined ? { note: values.note } : {}),
          ...(values.recurrence ? { recurrence: values.recurrence } : {}),
        },
      }),
    onSuccess: (_result, values) => {
      invalidate();
      callbacks.onEntryUpdated();
      notify.ok(values.recurrence ? "Repeat set up" : "Entry updated");
    },
    onError,
  });

  const deleteEntryMutation = useMutation({
    mutationFn: (entryId: string) => deleteEntryFn({ data: { token, ...scope, entryId } }),
    onSuccess: () => {
      invalidate();
      notify.ok("Entry removed");
    },
    onError,
  });

  const upsertPersonMutation = useMutation({
    mutationFn: (values: PersonDraft) => upsertPersonFn({ data: { token, ...values } }),
    onSuccess: () => {
      invalidate();
      notify.ok("Person saved");
      callbacks.onPersonSaved();
    },
    onError,
  });

  const deletePersonMutation = useMutation({
    mutationFn: (personId: string) => deletePersonFn({ data: { token, personId } }),
    onSuccess: () => {
      invalidate();
      notify.ok("Person removed");
    },
    onError,
  });

  const createShareLinkMutation = useMutation({
    mutationFn: (values: ShareLinkDraft) => createShareLinkFn({ data: { token, ...values } }),
    onSuccess: (result) => {
      invalidate();
      const url = `${window.location.origin}/p/${result.token}`;
      void navigator.clipboard.writeText(url).then(
        () => notify.ok("Link copied. This is the only time we can show it."),
        () => notify.ok(url),
      );
    },
    onError,
  });

  const revokeShareLinkMutation = useMutation({
    mutationFn: (linkId: string) => revokeShareLinkFn({ data: { token, linkId } }),
    onSuccess: () => {
      invalidate();
      notify.ok("Link revoked");
    },
    onError,
  });

  const updateSettingsMutation = useMutation({
    mutationFn: (values: PotSettingsDraft) =>
      updatePotSettingsFn({ data: { token, ...scope, ...values } }),
    onSuccess: () => {
      invalidate();
      notify.ok("Settings saved");
    },
    onError,
  });

  const createSubJarMutation = useMutation({
    mutationFn: (values: { name: string; currency?: string; currencySymbol?: string }) =>
      // scope would send `potId`, but this fn nests under `parentPotId`.
      createSubJarFn({
        data: { token, ...(potId ? { parentPotId: potId } : {}), ...values },
      }),
    onSuccess: (pot) => {
      invalidate();
      notify.ok("Sub-jar added");
      callbacks.onSubJarCreated?.(pot.id);
    },
    onError,
  });

  const linkSubJarMutation = useMutation({
    mutationFn: (childPotId: string) =>
      linkSubJarFn({
        data: { token, ...(potId ? { parentPotId: potId } : {}), childPotId },
      }),
    onSuccess: (result) => {
      invalidate();
      // The jar has moved inside this one, so it's no longer offerable elsewhere
      // and no longer a top-level jar.
      queryClient.invalidateQueries({ queryKey: ["linkable-jars"] });
      queryClient.invalidateQueries({ queryKey: ["my-jars"] });
      notify.ok(`"${result.name}" is now a sub-jar`);
      callbacks.onSubJarCreated?.(result.potId);
    },
    onError,
  });

  const unlinkSubJarMutation = useMutation({
    mutationFn: (id: string) => unlinkSubJarFn({ data: { token, potId: id } }),
    onSuccess: () => {
      invalidate();
      queryClient.invalidateQueries({ queryKey: ["linkable-jars"] });
      queryClient.invalidateQueries({ queryKey: ["my-jars"] });
      notify.ok("Sub-jar unlinked — it still works on its own");
    },
    onError,
  });

  const renameSubJarMutation = useMutation({
    mutationFn: (values: { potId: string; name: string }) =>
      renameSubJarFn({ data: { token, ...values } }),
    onSuccess: () => {
      invalidate();
      notify.ok("Jar renamed");
    },
    onError,
  });

  const deleteSubJarMutation = useMutation({
    mutationFn: (id: string) => deleteSubJarFn({ data: { token, potId: id } }),
    onSuccess: () => {
      invalidate();
      notify.ok("Sub-jar removed");
    },
    onError,
  });

  const restoreDeleteGroupMutation = useMutation({
    mutationFn: (deleteGroup: string) => restoreDeleteGroupFn({ data: { token, deleteGroup } }),
    onSuccess: () => {
      invalidate();
      notify.ok("Restored");
    },
    onError,
  });

  return {
    setRecurringPaused: setRecurringPausedMutation,
    cancelRecurring: cancelRecurringMutation,
    updateRecurring: updateRecurringMutation,
    createSubJar: createSubJarMutation,
    linkSubJar: linkSubJarMutation,
    unlinkSubJar: unlinkSubJarMutation,
    renameSubJar: renameSubJarMutation,
    deleteSubJar: deleteSubJarMutation,
    restoreDeleteGroup: restoreDeleteGroupMutation,
    createEntry: createEntryMutation,
    updateEntry: updateEntryMutation,
    deleteEntry: deleteEntryMutation,
    upsertPerson: upsertPersonMutation,
    deletePerson: deletePersonMutation,
    createShareLink: createShareLinkMutation,
    revokeShareLink: revokeShareLinkMutation,
    updateSettings: updateSettingsMutation,
  };
}
