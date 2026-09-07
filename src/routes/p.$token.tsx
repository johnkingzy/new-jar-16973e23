import { createFileRoute, Link, useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { ArrowLeft, ChevronRight, Minus, Network, Plus, Rows3 } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { toast } from "sonner";
import { JarVisualization } from "@/components/JarVisualization";
import { EntryForm } from "@/components/EntryForm";
import { StatPill } from "@/components/StatPill";
import { JarTopBar } from "@/components/JarTopBar";
import { JarStatusTile } from "@/components/JarStatusTile";
import { JarUpcomingTile } from "@/components/JarUpcomingTile";
import { JarActivityTile } from "@/components/JarActivityTile";
import { ManageJarSheet, type ManageTab } from "@/components/ManageJarSheet";
import { KeepJarDialog, SaveJarBanner } from "@/components/KeepJar";
import { ClaimJarPrompt } from "@/components/ClaimJarPrompt";
import { SubJarsTile } from "@/components/SubJarsTile";
import { JarGraph } from "@/components/JarGraph";
import { AllocateForm } from "@/components/AllocateForm";
import { getPotData, claimJar } from "@/lib/pots.functions";
import {
  computeProjection,
  computeStatus,
  formatCurrency,
  formatDay,
  summariseEntries,
  type EntryRecord,
} from "@/lib/jar-format";
import { describeRole } from "@/lib/roles";
import { usePotMutations } from "@/hooks/use-pot-mutations";
import {
  clearPendingClaim,
  declineClaim,
  hasDeclinedClaim,
  JUST_CREATED_KEY,
  useAuthUser,
} from "@/hooks/use-auth";

/** Which jar in the tree is open, and whether the map view is showing. */
type PotSearch = { j?: string; view?: "map" };

export const Route = createFileRoute("/p/$token")({
  head: () => ({
    meta: [
      { title: "Money Jar" },
      { name: "description", content: "A shared money pot for tracking money in and money out." },
      { property: "og:title", content: "Money Jar" },
      {
        property: "og:description",
        content: "A shared money pot for tracking money in and money out.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  validateSearch: (search: Record<string, unknown>): PotSearch => {
    const next: PotSearch = {};
    if (typeof search["j"] === "string") next.j = search["j"];
    if (search["view"] === "map") next.view = "map";
    return next;
  },
  component: PotPage,
});

function PotPage() {
  const { token } = useParams({ from: "/p/$token" });
  const { j: scopeId, view } = useSearch({ from: "/p/$token" });
  const navigate = useNavigate();
  const fetchPot = useServerFn(getPotData);
  const queryClient = useQueryClient();
  const { user, loading: authLoading } = useAuthUser();
  const claimJarFn = useServerFn(claimJar);

  const [keepOpen, setKeepOpen] = useState(false);
  const [justLinked, setJustLinked] = useState(false);
  const [claiming, setClaiming] = useState(false);
  // Hides the prompt for the rest of this page view. The durable per-jar record
  // lives in localStorage; this is just so the banner disappears on click.
  const [claimDismissed, setClaimDismissed] = useState(false);

  const [entrySheet, setEntrySheet] = useState<null | "in" | "out">(null);
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [manageTab, setManageTab] = useState<ManageTab>("share");
  const [manageOpen, setManageOpen] = useState(false);
  const [returnToEntry, setReturnToEntry] = useState<null | "in" | "out">(null);
  const [allocateTo, setAllocateTo] = useState<string | null>(null);

  const openJar = (potId: string | undefined) =>
    navigate({
      to: "/p/$token",
      params: { token },
      search: (prev): PotSearch => {
        const next: PotSearch = { ...prev };
        if (potId) next.j = potId;
        else delete next.j;
        return next;
      },
    });

  const { data, isLoading, error } = useQuery({
    queryKey: ["pot", token, scopeId ?? "root"],
    queryFn: () => fetchPot({ data: { token, ...(scopeId ? { potId: scopeId } : {}) } }),
  });

  const openManage = (tab: ManageTab) => {
    setManageTab(tab);
    setManageOpen(true);
  };

  const mutations = usePotMutations(token, scopeId, {
    onSubJarCreated: () => undefined,
    onAllocated: () => setAllocateTo(null),
    onEntryCreated: () => setEntrySheet(null),
    onEntryUpdated: () => setEditingEntryId(null),
    // Adding a person mid-entry should drop the user back into the entry sheet.
    onPersonSaved: () => {
      if (!returnToEntry) return;
      setManageOpen(false);
      setEntrySheet(returnToEntry);
      setReturnToEntry(null);
    },
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (sessionStorage.getItem(JUST_CREATED_KEY) === token) {
      sessionStorage.removeItem(JUST_CREATED_KEY);
      setKeepOpen(true);
    }
  }, [token]);

  const linkJarToEmail = async (address: string) => {
    try {
      await claimJarFn({ data: { token } });
      // Only drop the stashed token once the claim actually landed, and only if
      // it's this jar's token -- the stash is a single slot.
      clearPendingClaim(token);
      setJustLinked(true);
      queryClient.invalidateQueries({ queryKey: ["pot", token] });
      queryClient.invalidateQueries({ queryKey: ["my-jars"] });
      toast.success(`Saved to ${address}`);
      setKeepOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't save this jar");
      throw err;
    }
  };

  // Saving a jar to somebody's account is their call, so ask rather than doing it
  // in the background. The previous version claimed silently on mount and
  // swallowed every failure in a bare `.catch`, which is why a broken claim
  // looked exactly like a working one.
  const confirmClaim = async () => {
    setClaiming(true);
    try {
      const result = await claimJarFn({ data: { token } });
      clearPendingClaim(token);
      setJustLinked(true);
      setKeepOpen(false);
      queryClient.invalidateQueries({ queryKey: ["pot", token] });
      queryClient.invalidateQueries({ queryKey: ["my-jars"] });
      toast.success(
        result.alreadyLinked
          ? "This jar is already in your jars."
          : `Saved to your account as ${describeRole(result.role)}`,
      );
    } catch (err) {
      // Surfaced, not swallowed. This is the whole point of the change.
      toast.error(err instanceof Error ? err.message : "Couldn't save this jar to your account.");
    } finally {
      setClaiming(false);
    }
  };

  const dismissClaim = () => {
    declineClaim(token);
    setClaimDismissed(true);
  };

  if (isLoading) {
    return (
      <div className="surface-playful flex min-h-screen items-center justify-center p-6">
        <div className="glass rounded-3xl p-8 text-center">
          <div className="mx-auto mb-4 h-12 w-12 animate-spin rounded-full border-4 border-primary border-t-transparent" />
          <p className="text-lg font-semibold text-muted-foreground">Loading your jar...</p>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="surface-playful flex min-h-screen items-center justify-center p-6">
        <div className="glass max-w-md rounded-3xl p-8 text-center">
          <h1 className="mb-2 text-2xl font-black">Oops</h1>
          <p className="mb-6 text-muted-foreground">
            {error?.message ?? "This link doesn't seem to work."}
          </p>
          <Link to="/" className="btn-jar">
            <ArrowLeft className="h-5 w-5" />
            Make a new jar
          </Link>
        </div>
      </div>
    );
  }

  const { pot, people, entries, links, permission, tree, children, ancestors, rootPot } = data;
  const allEntries = entries as EntryRecord[];

  const {
    settled,
    upcoming,
    totalIn,
    totalOut,
    balance,
    upcomingNet,
    projectedBalance,
    nextUpcoming,
  } = summariseEntries(allEntries);

  const editingEntry = allEntries.find((e) => e.id === editingEntryId) ?? null;

  const projection = computeProjection(
    balance,
    pot.repeat_amount,
    pot.repeat_interval_days,
    pot.repeat_start_date,
  );
  const status = computeStatus(balance, projection);

  const canEdit =
    permission === "owner" || permission === "editor" || permission === "scoped_editor";
  const isOwner = permission === "owner";

  const unallocated = balance;
  const showMap = view === "map";

  const deleteEntry = (entryId: string) => {
    if (mutations.deleteEntry.isPending) return;
    mutations.deleteEntry.mutate(entryId);
  };

  // Signed in and this jar isn't on the account yet, so it's offerable.
  //
  // `!authLoading` is load-bearing beyond avoiding a flash: `claimDeclined` reads
  // localStorage during render, and useAuthUser starts as { loading: true,
  // user: null } on the server and on the first client render alike. That's what
  // keeps this branch out of hydration entirely. Don't drop it.
  const canClaim = !authLoading && Boolean(user) && !data.savedToAccount && !justLinked;
  const claimDeclined = claimDismissed || hasDeclinedClaim(token);

  return (
    <div className="surface-playful min-h-screen w-full max-w-full overflow-x-hidden pb-16">
      <JarTopBar
        name={pot.name}
        currency={pot.currency}
        permission={permission}
        showMyJars={Boolean(user)}
        // The persistent counterpart to the prompt below, and its exact complement
        // on `claimDeclined`: it appears only once the prompt is gone. So "Not now"
        // is never a one-way door, yet the two never compete for the same action
        // (nor crowd a fourth icon into the bar on a phone).
        canSaveToAccount={canClaim && claimDeclined}
        savePending={claiming}
        onSaveToAccount={() => void confirmClaim()}
        onOpenShare={() => openManage("share")}
        onOpenSettings={() => openManage("settings")}
      />

      {/* Wait for the auth check before deciding, otherwise the banner flashes
          at signed-in users on every load. */}
      {!authLoading && !user && !data.savedToAccount && !justLinked && !keepOpen && (
        <SaveJarBanner
          token={token}
          role={permission}
          onLinked={(address) => void linkJarToEmail(address)}
        />
      )}

      {/* Signed in, but this jar isn't theirs yet: ask before filing it away. */}
      {canClaim && user?.email && !keepOpen && !claimDeclined && (
        <ClaimJarPrompt
          email={user.email}
          role={permission}
          pending={claiming}
          onSave={() => void confirmClaim()}
          onDismiss={dismissClaim}
        />
      )}

      <KeepJarDialog
        // Deliberately not gated on `!user`: verifying flips `user` truthy and
        // would rip the dialog away mid-flow before the claim resolves.
        open={keepOpen && isOwner && !data.savedToAccount && !justLinked}
        token={token}
        onSkip={() => setKeepOpen(false)}
        onLinked={(address) => linkJarToEmail(address)}
      />

      <div className="mx-auto flex w-full min-w-0 max-w-6xl flex-wrap items-center gap-2 px-3 pt-4 [padding-left:max(0.75rem,env(safe-area-inset-left))] [padding-right:max(0.75rem,env(safe-area-inset-right))] sm:px-4">
        <nav className="flex min-w-0 flex-1 flex-wrap items-center gap-1 text-sm font-semibold">
          <button
            type="button"
            onClick={() => openJar(undefined)}
            className={
              scopeId ? "truncate text-muted-foreground hover:text-foreground" : "truncate"
            }
          >
            {rootPot.name}
          </button>
          {ancestors
            .filter((a) => a.id !== rootPot.id)
            .map((a) => (
              <span key={a.id} className="flex min-w-0 items-center gap-1">
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <button
                  type="button"
                  onClick={() => openJar(a.id)}
                  className="truncate text-muted-foreground hover:text-foreground"
                >
                  {a.name}
                </button>
              </span>
            ))}
          {scopeId && (
            <span className="flex min-w-0 items-center gap-1">
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate">{pot.name}</span>
            </span>
          )}
        </nav>

        {tree.length > 1 && (
          <button
            type="button"
            onClick={() =>
              navigate({
                to: "/p/$token",
                params: { token },
                search: (prev): PotSearch => {
                  const next: PotSearch = { ...prev };
                  if (showMap) delete next.view;
                  else next.view = "map";
                  return next;
                },
              })
            }
            className="glass flex shrink-0 items-center gap-1.5 rounded-2xl px-3 py-1.5 text-xs font-bold uppercase tracking-wider"
          >
            {showMap ? <Rows3 className="h-4 w-4" /> : <Network className="h-4 w-4" />}
            {showMap ? "Jars" : "Map"}
          </button>
        )}
      </div>

      {showMap && tree.length > 1 && (
        <div className="mx-auto mt-3 w-full min-w-0 max-w-6xl px-3 [padding-left:max(0.75rem,env(safe-area-inset-left))] [padding-right:max(0.75rem,env(safe-area-inset-right))] sm:px-4">
          <JarGraph
            nodes={tree}
            rootId={rootPot.id}
            activeId={pot.id}
            currencySymbol={pot.currency_symbol}
            onOpen={(id) => openJar(id === rootPot.id ? undefined : id)}
          />
        </div>
      )}

      <div className="mx-auto grid w-full min-w-0 max-w-6xl gap-4 px-3 [padding-left:max(0.75rem,env(safe-area-inset-left))] [padding-right:max(0.75rem,env(safe-area-inset-right))] py-5 sm:gap-5 sm:px-4 sm:py-6 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        {/* Jar panel */}
        <motion.section
          initial={{ scale: 0.96, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 120, damping: 16 }}
          className="glass relative min-w-0 overflow-hidden rounded-[2rem] p-4 sm:rounded-[2.25rem] sm:p-5"
        >
          <div className="grid grid-cols-2 items-start gap-2 sm:flex sm:flex-wrap sm:justify-between sm:gap-3">
            <StatPill label="In" value={formatCurrency(pot.currency_symbol, totalIn)} tone="in" />
            <StatPill
              label="Out"
              value={formatCurrency(pot.currency_symbol, totalOut)}
              tone="out"
            />
          </div>

          <JarVisualization
            balance={balance}
            target={projection ? balance + projection.owed : null}
            status={status}
            currencySymbol={pot.currency_symbol}
            pendingBalance={upcoming.length > 0 ? projectedBalance : null}
            pendingLabel={nextUpcoming ? `on ${formatDay(nextUpcoming.entry_date)}` : undefined}
          />

          {canEdit && (
            <div className="mt-2 grid grid-cols-2 gap-3">
              <motion.button
                whileTap={{ scale: 0.97 }}
                onClick={() => setEntrySheet("in")}
                className="btn-money-in"
              >
                <Plus className="h-5 w-5" />
                Money In
              </motion.button>
              <motion.button
                whileTap={{ scale: 0.97 }}
                onClick={() => setEntrySheet("out")}
                className="btn-money-out"
              >
                <Minus className="h-5 w-5" />
                Money Out
              </motion.button>
            </div>
          )}
        </motion.section>

        {/* Right bento column */}
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-5">
          <JarStatusTile
            status={status}
            balance={balance}
            currencySymbol={pot.currency_symbol}
            repeatAmount={pot.repeat_amount}
            projection={projection}
          />

          <JarUpcomingTile
            upcoming={upcoming}
            upcomingNet={upcomingNet}
            people={people}
            currencySymbol={pot.currency_symbol}
            canEdit={canEdit}
            onEdit={setEditingEntryId}
            onDelete={deleteEntry}
          />

          <SubJarsTile
            children={children}
            currencySymbol={pot.currency_symbol}
            currency={pot.currency}
            parentName={pot.name}
            unallocated={unallocated}
            canEdit={canEdit}
            isOwner={isOwner}
            creating={mutations.createSubJar.isPending}
            linking={mutations.linkSubJar.isPending}
            onOpen={(id) => openJar(id)}
            onCreate={(values) => mutations.createSubJar.mutate(values)}
            onLink={(childToken) => mutations.linkSubJar.mutate(childToken)}
            onUnlink={(id) => mutations.unlinkSubJar.mutate(id)}
            onDelete={(id) => mutations.deleteSubJar.mutate(id)}
            onMoveMoney={(id) => setAllocateTo(id)}
          />

          <JarActivityTile
            settled={settled}
            people={people}
            currencySymbol={pot.currency_symbol}
            canEdit={canEdit}
            showPeopleLink={isOwner}
            onOpenPeople={() => openManage("people")}
            onEdit={setEditingEntryId}
            onDelete={deleteEntry}
          />
        </div>
      </div>

      {/* Add entry sheet */}
      <Sheet open={!!entrySheet} onOpenChange={(open) => !open && setEntrySheet(null)}>
        <SheetContent
          side="bottom"
          className="glass-strong max-h-[92vh] w-full max-w-full overflow-x-hidden overflow-y-auto rounded-t-[2rem] border-0"
        >
          <SheetHeader>
            <SheetTitle className="font-display text-xl font-bold">
              {entrySheet === "out" ? "Money out" : "Money in"}
            </SheetTitle>
          </SheetHeader>
          <div className="mx-auto w-full min-w-0 max-w-md px-1 pb-6">
            {entrySheet && (
              <EntryForm
                people={people}
                currencySymbol={pot.currency_symbol}
                submitLabel={entrySheet === "out" ? "Take out" : "Add to jar"}
                defaultDirection={entrySheet}
                lockDirection
                onAddPerson={() => {
                  setReturnToEntry(entrySheet);
                  setEntrySheet(null);
                  openManage("people");
                }}
                onCancel={() => setEntrySheet(null)}
                onSubmit={(values) => mutations.createEntry.mutate(values)}
              />
            )}
          </div>
        </SheetContent>
      </Sheet>

      <Sheet open={!!allocateTo} onOpenChange={(open) => !open && setAllocateTo(null)}>
        <SheetContent
          side="bottom"
          className="glass-strong max-h-[92vh] w-full max-w-full overflow-x-hidden overflow-y-auto rounded-t-[2rem] border-0"
        >
          <SheetHeader>
            <SheetTitle className="font-display text-xl font-bold">Move money</SheetTitle>
          </SheetHeader>
          <div className="mx-auto w-full min-w-0 max-w-md px-1 pb-6">
            {allocateTo && (
              <AllocateForm
                children={children}
                defaultToPotId={allocateTo}
                currencySymbol={pot.currency_symbol}
                available={balance}
                pending={mutations.allocate.isPending}
                onCancel={() => setAllocateTo(null)}
                onSubmit={(values) => mutations.allocate.mutate(values)}
              />
            )}
          </div>
        </SheetContent>
      </Sheet>

      <ManageJarSheet
        open={manageOpen}
        onOpenChange={(open) => {
          setManageOpen(open);
          if (!open) setReturnToEntry(null);
        }}
        tab={manageTab}
        onTabChange={setManageTab}
        pot={pot}
        people={people}
        links={links}
        potToken={token}
        onSavePerson={(p) => mutations.upsertPerson.mutate(p)}
        onCreateLink={(l) => mutations.createShareLink.mutate(l)}
        onRevokeLink={(id) => mutations.revokeShareLink.mutate(id)}
        onSaveSettings={(s) => mutations.updateSettings.mutate(s)}
      />

      {/* Edit entry dialog */}
      <Dialog open={!!editingEntryId} onOpenChange={(open) => !open && setEditingEntryId(null)}>
        <DialogContent className="glass-strong max-h-[92vh] w-[calc(100vw-1.5rem)] max-w-full overflow-x-hidden overflow-y-auto rounded-3xl border-0 sm:w-full sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display text-xl font-bold">Edit entry</DialogTitle>
          </DialogHeader>
          {editingEntry && (
            <EntryForm
              key={editingEntry.id}
              people={people}
              currencySymbol={pot.currency_symbol}
              submitLabel="Save changes"
              onCancel={() => setEditingEntryId(null)}
              defaultDirection={editingEntry.direction}
              lockDirection
              initialValues={{
                amount: editingEntry.amount,
                personId: editingEntry.person_id ?? undefined,
                entryDate: editingEntry.entry_date,
                note: editingEntry.note ?? "",
              }}
              onSubmit={(values) =>
                mutations.updateEntry.mutate({ id: editingEntry.id, ...values })
              }
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
