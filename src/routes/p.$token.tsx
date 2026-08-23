import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Plus,
  Minus,
  Settings,
  Share2,
  Users,
  ArrowLeft,
  Trash2,
  Pencil,
  Clock,
  Check,
  Copy,
  Eye,
  PencilLine,
  UserCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import { JarVisualization } from "@/components/JarVisualization";
import { EntryForm } from "@/components/EntryForm";
import { ThemeToggle } from "@/components/ThemeToggle";
import {
  getPotData,
  createEntry,
  updateEntry,
  deleteEntry,
  upsertPerson,
  createShareLink,
  revokeShareLink,
  updatePotSettings,
  claimJar,
} from "@/lib/pots.functions";
import type { Person } from "@/lib/pots.server";
import { describeRole, type ShareRole } from "@/lib/roles";
import { KeepJarDialog, SaveJarBanner } from "@/components/KeepJar";
import { clearPendingClaim, JUST_CREATED_KEY, useAuthUser } from "@/hooks/use-auth";

export const Route = createFileRoute("/p/$token")({
  head: () => ({
    meta: [
      { title: "Money Jar" },
      { name: "description", content: "A shared money pot for tracking money in and money out." },
      { property: "og:title", content: "Money Jar" },
      { property: "og:description", content: "A shared money pot for tracking money in and money out." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PotPage,
});

type EntryRecord = {
  id: string;
  direction: "in" | "out";
  amount: number;
  person_id: string | null;
  entry_date: string;
  note: string | null;
};

function formatCurrency(symbol: string, value: number) {
  return `${symbol}${(Math.abs(value) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function todayISO() {
  return new Date().toISOString().split("T")[0] ?? "";
}

function formatDay(dateStr: string) {
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function computeStatus(balance: number, projection: ReturnType<typeof useProjection>) {
  if (balance < 0) return "owe";
  if (projection && projection.shortfall > 0) return "low";
  return "funded";
}

function useProjection(
  balance: number,
  repeatAmount: number | null,
  repeatIntervalDays: number | null,
  repeatStartDate: string | null,
) {
  if (!repeatAmount || !repeatIntervalDays || !repeatStartDate || repeatAmount <= 0) return null;

  const start = new Date(repeatStartDate);
  const today = new Date();
  if (start > today) {
    return {
      nextPaymentDate: start.toISOString().split("T")[0],
      owed: 0,
      shortfall: 0,
      paymentsUntilFunded: 0,
    };
  }

  const daysSinceStart = Math.max(0, Math.floor((today.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)));
  const periodsElapsed = Math.floor(daysSinceStart / repeatIntervalDays);
  const totalOwed = (periodsElapsed + 1) * repeatAmount;
  const owed = Math.max(0, totalOwed - balance);
  const shortfall = owed;

  const nextPeriod = periodsElapsed + 1;
  const nextPayment = new Date(start.getTime() + nextPeriod * repeatIntervalDays * 24 * 60 * 60 * 1000);
  const paymentsUntilFunded = Math.ceil((totalOwed - balance) / repeatAmount);

  return {
    nextPaymentDate: nextPayment.toISOString().split("T")[0],
    owed,
    shortfall,
    paymentsUntilFunded: Math.max(0, paymentsUntilFunded),
  };
}

function PotPage() {
  const { token } = useParams({ from: "/p/$token" });
  const fetchPot = useServerFn(getPotData);
  const queryClient = useQueryClient();
  const { user, loading: authLoading } = useAuthUser();
  const claimJarFn = useServerFn(claimJar);
  const [keepOpen, setKeepOpen] = useState(false);
  const [justLinked, setJustLinked] = useState(false);
  const autoClaimed = useRef(false);

  const { data, isLoading, error } = useQuery({
    queryKey: ["pot", token],
    queryFn: () => fetchPot({ data: { token } }),
  });

  const [entrySheet, setEntrySheet] = useState<null | "in" | "out">(null);
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [manageTab, setManageTab] = useState<"people" | "share" | "settings">("share");
  const [manageOpen, setManageOpen] = useState(false);
  const [returnToEntry, setReturnToEntry] = useState<null | "in" | "out">(null);

  const createEntryFn = useServerFn(createEntry);
  const updateEntryFn = useServerFn(updateEntry);
  const deleteEntryFn = useServerFn(deleteEntry);
  const upsertPersonFn = useServerFn(upsertPerson);
  const createShareLinkFn = useServerFn(createShareLink);
  const revokeShareLinkFn = useServerFn(revokeShareLink);
  const updatePotSettingsFn = useServerFn(updatePotSettings);

  const createEntryMutation = useMutation({
    mutationFn: (values: { direction: "in" | "out"; amount: number; personId: string; entryDate: string; note?: string | undefined }) =>
      createEntryFn({ data: { token, ...values, amount: Math.round(values.amount * 100) } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pot", token] });
      setEntrySheet(null);
      toast.success("Entry added");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const updateEntryMutation = useMutation({
    mutationFn: (values: { id: string; direction?: "in" | "out" | undefined; amount?: number | undefined; personId?: string | undefined; entryDate?: string | undefined; note?: string | undefined }) =>
      updateEntryFn({
        data: {
          token,
          entryId: values.id,
          ...values,
          ...(values.amount !== undefined ? { amount: Math.round(values.amount * 100) } : {}),
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pot", token] });
      setEditingEntryId(null);
      toast.success("Entry updated");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteEntryMutation = useMutation({
    mutationFn: (entryId: string) => deleteEntryFn({ data: { token, entryId } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pot", token] });
      toast.success("Entry removed");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const upsertPersonMutation = useMutation({
    mutationFn: (values: { id?: string | undefined; name: string; note?: string | undefined; archived?: boolean | undefined }) =>
      upsertPersonFn({ data: { token, ...values } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pot", token] });
      toast.success("Person saved");
      if (returnToEntry) {
        setManageOpen(false);
        setEntrySheet(returnToEntry);
        setReturnToEntry(null);
      }
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const createShareLinkMutation = useMutation({
    mutationFn: (values: { label: string; role: ShareRole; allowedPersonIds?: string[] | undefined }) =>
      createShareLinkFn({ data: { token, ...values } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pot", token] });
      toast.success("Share link created");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const revokeShareLinkMutation = useMutation({
    mutationFn: (linkId: string) => revokeShareLinkFn({ data: { token, linkId } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pot", token] });
      toast.success("Link revoked");
    },
    onError: (err: Error) => toast.error(err.message),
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
      autoClaimed.current = true;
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

  // Opening any jar link while signed in files it under the account, keeping
  // whatever role that link grants. A viewer link stays a viewer.
  useEffect(() => {
    if (!user || !data || data.savedToAccount) return;
    if (autoClaimed.current) return;
    autoClaimed.current = true;
    claimJarFn({ data: { token } })
      .then((result) => {
        queryClient.invalidateQueries({ queryKey: ["pot", token] });
        queryClient.invalidateQueries({ queryKey: ["my-jars"] });
        clearPendingClaim(token);
        setKeepOpen(false);
        if (!result.alreadyLinked) {
          toast.success(`Added to your jars as ${describeRole(result.role)}`);
        }
      })
      .catch(() => {
        autoClaimed.current = false;
      });
  }, [user, data, token, claimJarFn, queryClient]);

  const updateSettingsMutation = useMutation({
    mutationFn: (values: { name?: string; repeatAmount?: number | null; repeatIntervalDays?: number | null; repeatStartDate?: string | null; repeatPersonId?: string | null }) =>
      updatePotSettingsFn({ data: { token, ...values } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pot", token] });
      toast.success("Settings saved");
    },
    onError: (err: Error) => toast.error(err.message),
  });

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
          <p className="mb-6 text-muted-foreground">{error?.message ?? "This link doesn't seem to work."}</p>
          <Link to="/" className="btn-jar">
            <ArrowLeft className="h-5 w-5" />
            Make a new jar
          </Link>
        </div>
      </div>
    );
  }

  const { pot, people, entries, links, permission } = data;

  const today = todayISO();
  const settled = (entries as EntryRecord[]).filter((e) => e.entry_date <= today);
  const upcoming = (entries as EntryRecord[])
    .filter((e) => e.entry_date > today)
    .sort((a, b) => a.entry_date.localeCompare(b.entry_date));

  const totalIn = settled.filter((e) => e.direction === "in").reduce((sum, e) => sum + e.amount, 0);
  const totalOut = settled.filter((e) => e.direction === "out").reduce((sum, e) => sum + e.amount, 0);
  const balance = totalIn - totalOut;
  const upcomingNet = upcoming.reduce((sum, e) => sum + (e.direction === "in" ? e.amount : -e.amount), 0);
  const projectedBalance = balance + upcomingNet;
  const nextUpcoming = upcoming[0];
  const editingEntry = (entries as EntryRecord[]).find((e) => e.id === editingEntryId) ?? null;

  const projection = useProjection(balance, pot.repeat_amount, pot.repeat_interval_days, pot.repeat_start_date);
  const status = computeStatus(balance, projection);

  const canEdit = permission === "owner" || permission === "editor" || permission === "scoped_editor";
  const isOwner = permission === "owner";

  const openManage = (tab: "people" | "share" | "settings") => {
    setManageTab(tab);
    setManageOpen(true);
  };

  return (
    <div className="surface-playful min-h-screen w-full max-w-full overflow-x-hidden pb-16">
      {/* Floating top bar (bento reference) */}
      <div className="sticky top-0 z-40 px-3 pt-3 [padding-left:max(0.75rem,env(safe-area-inset-left))] [padding-right:max(0.75rem,env(safe-area-inset-right))] sm:pt-4">
        <div className="glass-strong mx-auto flex w-full min-w-0 max-w-6xl items-center gap-2 rounded-3xl px-3 py-2.5 sm:gap-3 sm:px-5 sm:py-3">
          <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-accent text-lg">🏺</div>
            <div className="min-w-0">
              <div className="truncate font-display text-base font-bold leading-tight">{pot.name}</div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                {pot.currency} · {permission.replace("_", " ")}
              </div>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            {user && (
              <Link
                to="/jars"
                className="rounded-full px-2 py-2 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground sm:px-3"
              >
                Your jars
              </Link>
            )}
            <Link to="/" className="hidden rounded-full px-3 py-2 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground sm:block">
              New jar
            </Link>
            <ThemeToggle />
            {isOwner && (
              <>
                <Button size="icon" variant="ghost" aria-label="Share jar" className="h-10 w-10 rounded-full" onClick={() => openManage("share")}>
                  <Share2 className="h-5 w-5" />
                </Button>
                <Button size="icon" variant="ghost" aria-label="Jar settings" className="h-10 w-10 rounded-full" onClick={() => openManage("settings")}>
                  <Settings className="h-5 w-5" />
                </Button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Wait for the auth check before deciding, otherwise the banner flashes
          at signed-in users on every load. */}
      {!authLoading && !user && !data.savedToAccount && !justLinked && !keepOpen && (
        <SaveJarBanner
          token={token}
          role={permission}
          onLinked={(address) => void linkJarToEmail(address)}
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
            <StatPill label="Out" value={formatCurrency(pot.currency_symbol, totalOut)} tone="out" />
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
          {/* Status / projection tile */}
          <motion.div
            initial={{ y: 16, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ delay: 0.05 }}
            className="glass min-w-0 rounded-[1.75rem] p-4 sm:rounded-[2rem] sm:p-5"
          >
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Status</span>
              <span
                className="rounded-full px-3 py-1 text-xs font-bold"
                style={{
                  background: `var(--color-state-${status === "owe" ? "owe" : status === "low" ? "low" : "funded"})`,
                  color: "var(--color-state-foreground)",
                }}
              >
                {status === "funded" ? "All good" : status === "low" ? "Running low" : "Top up needed"}
              </span>
            </div>
            <p className="text-sm text-muted-foreground">
              {status === "funded" && "The jar is funded for upcoming payments."}
              {status === "low" && projection &&
                `You owe ${formatCurrency(pot.currency_symbol, projection.owed)} by ${projection.nextPaymentDate}.`}
              {status === "owe" && `The jar is short ${formatCurrency(pot.currency_symbol, Math.abs(balance))}.`}
            </p>

            {projection && (
              <div className="mt-4">
                <div className="mb-1 flex items-center justify-between text-xs font-semibold text-muted-foreground">
                  <span>Next payment {projection.nextPaymentDate}</span>
                  <span>{formatCurrency(pot.currency_symbol, pot.repeat_amount ?? 0)}</span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-secondary">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{
                      width: `${Math.min(100, Math.max(0, ((balance) / Math.max(1, balance + projection.owed)) * 100))}%`,
                    }}
                    transition={{ type: "spring", stiffness: 60, damping: 18 }}
                    className="h-full rounded-full"
                    style={{ background: "var(--color-state-funded)" }}
                  />
                </div>
              </div>
            )}
          </motion.div>

          {/* Upcoming tile */}
          <AnimatePresence initial={false}>
            {upcoming.length > 0 && (
              <motion.div
                initial={{ y: 16, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ opacity: 0 }}
                className="glass min-w-0 rounded-[1.75rem] p-4 sm:rounded-[2rem] sm:p-5"
              >
                <div className="mb-3 flex items-center gap-2">
                  <Clock className="h-4 w-4 text-muted-foreground" />
                  <span className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Upcoming</span>
                  <span className="ml-auto number-tabular text-sm font-bold text-muted-foreground">
                    {upcomingNet >= 0 ? "+" : "−"}
                    {formatCurrency(pot.currency_symbol, upcomingNet)}
                  </span>
                </div>
                <div className="space-y-2">
                  {upcoming.map((entry) => (
                    <EntryRow
                      key={entry.id}
                      entry={entry}
                      people={people}
                      currencySymbol={pot.currency_symbol}
                      canEdit={canEdit}
                      pending
                      onEdit={() => setEditingEntryId(entry.id)}
                      onDelete={() => {
                        if (deleteEntryMutation.isPending) return;
                        deleteEntryMutation.mutate(entry.id);
                      }}
                    />
                  ))}
                </div>
                <p className="mt-3 text-xs text-muted-foreground">
                  Not counted in the jar yet — they land on their date.
                </p>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Activity tile */}
          <motion.div
            initial={{ y: 16, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ delay: 0.1 }}
            className="glass min-w-0 rounded-[1.75rem] p-4 sm:rounded-[2rem] sm:p-5"
          >
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Activity</span>
              {isOwner && (
                <button
                  onClick={() => openManage("people")}
                  className="flex items-center gap-1 text-xs font-bold text-primary"
                >
                  <Users className="h-3.5 w-3.5" />
                  People
                </button>
              )}
            </div>
            <div className="space-y-2">
              {settled.length === 0 && (
                <p className="py-6 text-center text-sm text-muted-foreground">No entries yet. Add the first one!</p>
              )}
              {settled.map((entry) => (
                <EntryRow
                  key={entry.id}
                  entry={entry}
                  people={people}
                  currencySymbol={pot.currency_symbol}
                  canEdit={canEdit}
                  onEdit={() => setEditingEntryId(entry.id)}
                  onDelete={() => {
                    if (deleteEntryMutation.isPending) return;
                    deleteEntryMutation.mutate(entry.id);
                  }}
                />
              ))}
            </div>
          </motion.div>
        </div>
      </div>

      {/* Add entry sheet */}
      <Sheet open={!!entrySheet} onOpenChange={(open) => !open && setEntrySheet(null)}>
        <SheetContent side="bottom" className="glass-strong max-h-[92vh] w-full max-w-full overflow-x-hidden overflow-y-auto rounded-t-[2rem] border-0">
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
                onSubmit={(values) => createEntryMutation.mutate(values)}
              />
            )}
          </div>
        </SheetContent>
      </Sheet>

      {/* Manage sheet: people / share / settings */}
      <Sheet
        open={manageOpen}
        onOpenChange={(open) => {
          setManageOpen(open);
          if (!open) setReturnToEntry(null);
        }}
      >
        <SheetContent side="right" className="glass-strong w-full max-w-full overflow-x-hidden overflow-y-auto border-0 sm:max-w-lg">
          <SheetHeader>
            <SheetTitle className="font-display text-xl font-bold">Manage jar</SheetTitle>
          </SheetHeader>
          <div className="space-y-5 px-1 pb-10 sm:px-4">
            <div className="glass flex gap-1 rounded-full p-1">
              {(["share", "people", "settings"] as const).map((tab) => (
                <button
                  key={tab}
                  onClick={() => setManageTab(tab)}
                  className={`flex-1 rounded-full px-3 py-2 text-sm font-bold capitalize transition-colors ${
                    manageTab === tab ? "bg-primary text-primary-foreground" : "text-muted-foreground"
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>

            {manageTab === "people" && <PeopleManager people={people} onSave={(p) => upsertPersonMutation.mutate(p)} />}
            {manageTab === "share" && (
              <ShareManager
                links={links}
                people={people}
                potToken={token}
                onCreate={(l) => createShareLinkMutation.mutate(l)}
                onRevoke={(id) => revokeShareLinkMutation.mutate(id)}
              />
            )}
            {manageTab === "settings" && (
              <SettingsForm pot={pot} people={people} onSave={(s) => updateSettingsMutation.mutate(s)} />
            )}
          </div>
        </SheetContent>
      </Sheet>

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
              onSubmit={(values) => updateEntryMutation.mutate({ id: editingEntry.id, ...values })}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function StatPill({ label, value, tone }: { label: string; value: string; tone: "in" | "out" }) {
  return (
    <div className="glass-strong flex min-w-0 max-w-full items-center gap-2 rounded-full py-2 pl-2 pr-4">
      <span
        className="h-6 w-6 shrink-0 rounded-full"
        style={{
          background: tone === "in" ? "var(--color-money-in)" : "var(--color-money-out)",
          boxShadow: "inset 0 1px 0 0 var(--color-glass-highlight)",
        }}
      />
      <div className="min-w-0 leading-tight">
        <div className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">{label}</div>
        <div className="number-tabular truncate text-sm font-bold">{value}</div>
      </div>
    </div>
  );
}

function EntryRow({
  entry,
  people,
  currencySymbol,
  canEdit,
  pending,
  onEdit,
  onDelete,
}: {
  entry: EntryRecord;
  people: Person[];
  currencySymbol: string;
  canEdit: boolean;
  pending?: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const person = people.find((p) => p.id === entry.person_id);
  const isIn = entry.direction === "in";

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className={`group flex w-full min-w-0 items-center justify-between rounded-2xl bg-card px-3 py-2.5 ${
        pending ? "border border-dashed border-border" : ""
      }`}
    >
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold"
          style={{
            background: isIn ? "var(--color-money-in)" : "var(--color-money-out)",
            color: isIn ? "var(--color-money-in-foreground)" : "var(--color-money-out-foreground)",
          }}
        >
          {isIn ? <Plus className="h-4 w-4" /> : <Minus className="h-4 w-4" />}
        </span>
        <div className="min-w-0">
          <div className="truncate text-sm font-bold">{person?.name ?? "Unknown"}</div>
          <div className="truncate text-xs text-muted-foreground">
            {pending ? `Scheduled ${formatDay(entry.entry_date)}` : formatDay(entry.entry_date)}
            {entry.note ? ` · ${entry.note}` : ""}
          </div>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1 pl-2 sm:gap-2">
        <div
          className={`number-tabular whitespace-nowrap text-sm font-black ${pending ? "opacity-60" : ""}`}
          style={{ color: isIn ? "var(--color-money-in)" : "var(--color-money-out)" }}
        >
          {isIn ? "+" : "−"}
          {formatCurrency(currencySymbol, entry.amount)}
        </div>
        {canEdit && (
          <div className="flex gap-0.5 opacity-60 transition-opacity group-hover:opacity-100">
            <Button size="icon" variant="ghost" onClick={onEdit} className="h-8 w-8 rounded-full">
              <Pencil className="h-3.5 w-3.5" />
            </Button>
            <Button size="icon" variant="ghost" onClick={onDelete} className="h-8 w-8 rounded-full text-destructive">
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        )}
      </div>
    </motion.div>
  );
}

function PeopleManager({ people, onSave }: { people: Person[]; onSave: (p: { id?: string | undefined; name: string; note?: string | undefined; archived?: boolean | undefined }) => void }) {
  const [name, setName] = useState("");
  const [note, setNote] = useState("");

  return (
    <div className="space-y-3">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          onSave({ name: name.trim(), note: note.trim() || undefined });
          setName("");
          setNote("");
        }}
        className="glass space-y-2 rounded-3xl p-4"
      >
        <Input placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} className="h-12 rounded-2xl" />
        <Input placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} className="h-12 rounded-2xl" />
        <Button type="submit" className="btn-jar-secondary w-full rounded-2xl">
          <Plus className="h-4 w-4" />
          Add person
        </Button>
      </form>
      <div className="space-y-2">
        {people.map((p) => (
          <div key={p.id} className="flex items-center justify-between rounded-2xl bg-card px-4 py-3">
            <div>
              <div className="font-bold">{p.name}</div>
              {p.note && <div className="text-xs text-muted-foreground">{p.note}</div>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

const ROLE_OPTIONS: { value: ShareRole; title: string; blurb: string; icon: React.ReactNode }[] = [
  { value: "viewer", title: "Just look", blurb: "Sees balance and history. No buttons.", icon: <Eye className="h-4 w-4" /> },
  { value: "editor", title: "Add and edit", blurb: "The everyday collaborator.", icon: <PencilLine className="h-4 w-4" /> },
  { value: "scoped_editor", title: "Only entries for…", blurb: "Limited to the people you pick.", icon: <UserCheck className="h-4 w-4" /> },
];

function ShareManager({
  links,
  people,
  potToken,
  onCreate,
  onRevoke,
}: {
  links: { id: string; label: string | null; role: ShareRole; allowed_person_ids: string[]; revoked: boolean }[];
  people: Person[];
  potToken: string;
  onCreate: (l: { label: string; role: ShareRole; allowedPersonIds?: string[] | undefined }) => void;
  onRevoke: (id: string) => void;
}) {
  const [label, setLabel] = useState("");
  const [role, setRole] = useState<ShareRole>("viewer");
  const [allowedPersonIds, setAllowedPersonIds] = useState<string[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const baseUrl = typeof window !== "undefined" ? window.location.origin : "";

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim()) return;
    onCreate({
      label: label.trim(),
      role,
      allowedPersonIds: role === "scoped_editor" ? allowedPersonIds : undefined,
    });
    setLabel("");
    setRole("viewer");
    setAllowedPersonIds([]);
  };

  const copy = (id: string, url: string) => {
    navigator.clipboard.writeText(url);
    setCopiedId(id);
    toast.success("Link copied");
    setTimeout(() => setCopiedId((c) => (c === id ? null : c)), 1800);
  };

  return (
    <div className="space-y-5">
      <form onSubmit={handleCreate} className="glass space-y-4 rounded-3xl p-4">
        <div className="space-y-2">
          <Label className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Who's this for?</Label>
          <Input placeholder="e.g. Sam" value={label} onChange={(e) => setLabel(e.target.value)} className="h-12 rounded-2xl" />
        </div>

        <div className="space-y-2">
          <Label className="text-xs font-bold uppercase tracking-widest text-muted-foreground">They can…</Label>
          <div className="space-y-2">
            {ROLE_OPTIONS.map((opt) => {
              const active = role === opt.value;
              return (
                <button
                  type="button"
                  key={opt.value}
                  onClick={() => setRole(opt.value)}
                  className={`flex w-full items-start gap-3 rounded-2xl px-4 py-3 text-left transition-all ${
                    active ? "bg-card ring-2 ring-primary" : "bg-card/60 hover:bg-card"
                  }`}
                >
                  <span
                    className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
                    style={{ background: active ? "var(--color-state-funded)" : "var(--color-secondary)" }}
                  >
                    {opt.icon}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-bold">{opt.title}</span>
                    <span className="block text-xs text-muted-foreground">{opt.blurb}</span>
                  </span>
                  <span
                    className={`mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                      active ? "border-primary bg-primary" : "border-border"
                    }`}
                  >
                    {active && <Check className="h-3 w-3 text-primary-foreground" />}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {role === "scoped_editor" && (
          <div className="space-y-2 rounded-2xl bg-secondary/50 p-3">
            <div className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Can log entries for</div>
            <div className="flex flex-wrap gap-2">
              {people.map((p) => {
                const on = allowedPersonIds.includes(p.id);
                return (
                  <button
                    type="button"
                    key={p.id}
                    onClick={() =>
                      setAllowedPersonIds((prev) => (on ? prev.filter((id) => id !== p.id) : [...prev, p.id]))
                    }
                    className={`rounded-full px-3 py-1.5 text-sm font-semibold transition-colors ${
                      on ? "bg-primary text-primary-foreground" : "bg-card text-muted-foreground"
                    }`}
                  >
                    {p.name}
                  </button>
                );
              })}
              {people.length === 0 && <span className="text-xs text-muted-foreground">Add people first.</span>}
            </div>
          </div>
        )}

        <Button type="submit" className="btn-jar w-full rounded-2xl">
          <Share2 className="h-4 w-4" />
          Create link
        </Button>
      </form>

      <div className="space-y-3">
        {links
          .filter((l) => !l.revoked)
          .map((l) => {
            const url = `${baseUrl}/p/${potToken}?link=${l.id}`;
            return (
              <div key={l.id} className="glass rounded-3xl p-4">
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 sm:gap-3">

                  <div className="min-w-0">
                    <div className="truncate font-bold">{l.label ?? "Link"}</div>
                    <div className="text-xs capitalize text-muted-foreground">{l.role.replace("_", " ")}</div>
                  </div>
                  <button onClick={() => onRevoke(l.id)} className="text-xs font-bold text-destructive">
                    Revoke
                  </button>
                </div>
                <div className="mt-3 flex items-center gap-2 rounded-2xl bg-card px-3 py-2">
                  <span className="truncate text-xs text-muted-foreground">{url}</span>
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={() => copy(l.id, url)}
                    className="ml-auto h-8 w-8 shrink-0 rounded-full"
                  >
                    {copiedId === l.id ? <Check className="h-4 w-4 text-primary" /> : <Copy className="h-4 w-4" />}
                  </Button>
                </div>
              </div>
            );
          })}
      </div>
    </div>
  );
}

function SettingsForm({
  pot,
  people,
  onSave,
}: {
  pot: { name: string; repeat_amount: number | null; repeat_interval_days: number | null; repeat_start_date: string | null; repeat_person_id: string | null };
  people: Person[];
  onSave: (s: { name?: string; repeatAmount?: number | null; repeatIntervalDays?: number | null; repeatStartDate?: string | null; repeatPersonId?: string | null }) => void;
}) {
  const [name, setName] = useState(pot.name);
  const [enabled, setEnabled] = useState(!!pot.repeat_amount && !!pot.repeat_interval_days && !!pot.repeat_start_date);
  const [repeatAmount, setRepeatAmount] = useState(pot.repeat_amount != null ? (pot.repeat_amount / 100).toString() : "");
  const [repeatIntervalDays, setRepeatIntervalDays] = useState(pot.repeat_interval_days?.toString() ?? "14");
  const [repeatStartDate, setRepeatStartDate] = useState(pot.repeat_start_date ?? todayISO());
  const [repeatPersonId, setRepeatPersonId] = useState(pot.repeat_person_id ?? "");

  return (
    <div className="space-y-4">
      <div className="glass space-y-2 rounded-3xl p-4">
        <Label>Pot name</Label>
        <Input value={name} onChange={(e) => setName(e.target.value)} className="h-12 rounded-2xl" />
      </div>

      <div className="glass flex items-center justify-between rounded-3xl p-4">
        <div className="min-w-0 pr-3">
          <div className="font-bold">Repeating payment</div>
          <div className="text-xs text-muted-foreground">
            Turn this on if a fixed amount leaves the jar on a schedule (e.g. the cleaner gets £60
            every 14 days). The jar then tells you when it will run dry and how much to top up.
          </div>
        </div>
        <Switch checked={enabled} onCheckedChange={setEnabled} />
      </div>

      {enabled && (
        <div className="glass space-y-3 rounded-3xl p-4">
          <div className="space-y-2">
            <Label>Amount per payment</Label>
            <Input type="number" step="0.01" min="0" value={repeatAmount} onChange={(e) => setRepeatAmount(e.target.value)} className="h-12 rounded-2xl" />
          </div>
          <div className="space-y-2">
            <Label>Every (days)</Label>
            <Input type="number" min="1" value={repeatIntervalDays} onChange={(e) => setRepeatIntervalDays(e.target.value)} className="h-12 rounded-2xl" />
          </div>
          <div className="space-y-2">
            <Label>First payment date</Label>
            <Input type="date" value={repeatStartDate} onChange={(e) => setRepeatStartDate(e.target.value)} className="h-12 rounded-2xl" />
          </div>
          <div className="space-y-2">
            <Label>Paid to</Label>
            <Select value={repeatPersonId} onValueChange={setRepeatPersonId}>
              <SelectTrigger className="h-12 rounded-2xl">
                <SelectValue placeholder="Select receiver" />
              </SelectTrigger>
              <SelectContent>
                {people.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      )}

      <Button
        onClick={() =>
          onSave({
            name,
            repeatAmount: enabled ? (repeatAmount ? Math.round(parseFloat(repeatAmount) * 100) : null) : null,
            repeatIntervalDays: enabled ? (repeatIntervalDays ? parseInt(repeatIntervalDays) : null) : null,
            repeatStartDate: enabled ? repeatStartDate || null : null,
            repeatPersonId: enabled ? repeatPersonId || null : null,
          })
        }
        className="btn-jar w-full rounded-2xl"
      >
        Save settings
      </Button>
    </div>
  );
}
