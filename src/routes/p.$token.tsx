import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Plus, Settings, Share2, Users, ArrowLeft, Trash2, Pencil, ChevronDown, ChevronUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import { JarVisualization } from "@/components/JarVisualization";
import { EntryForm } from "@/components/EntryForm";
import { getPotData, createEntry, updateEntry, deleteEntry, upsertPerson, createShareLink, revokeShareLink, updatePotSettings } from "@/lib/pots.functions";
import type { Person, ShareRole } from "@/lib/pots.server";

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

function formatCurrency(symbol: string, value: number) {
  return `${symbol}${(Math.abs(value) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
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

  const { data, isLoading, error } = useQuery({
    queryKey: ["pot", token],
    queryFn: () => fetchPot({ data: { token } }),
  });

  const [showEntryForm, setShowEntryForm] = useState(false);
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [expandedSections, setExpandedSections] = useState({ ledger: true, people: false, share: false, settings: false });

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
      setShowEntryForm(false);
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
      <div className="surface-playful min-h-screen p-6 flex items-center justify-center">
        <div className="glass rounded-3xl p-8 text-center">
          <div className="mx-auto mb-4 h-12 w-12 animate-spin rounded-full border-4 border-primary border-t-transparent" />
          <p className="text-lg font-semibold text-muted-foreground">Loading your jar...</p>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="surface-playful min-h-screen p-6 flex items-center justify-center">
        <div className="glass rounded-3xl p-8 text-center max-w-md">
          <h1 className="text-2xl font-black mb-2">Oops</h1>
          <p className="text-muted-foreground mb-6">{error?.message ?? "This link doesn't seem to work."}</p>
          <Link to="/" className="btn-jar">
            <ArrowLeft className="h-5 w-5" />
            Make a new jar
          </Link>
        </div>
      </div>
    );
  }

  const { pot, people, entries, links, permission } = data;
  const totalIn = entries.filter((e) => e.direction === "in").reduce((sum, e) => sum + e.amount, 0);
  const totalOut = entries.filter((e) => e.direction === "out").reduce((sum, e) => sum + e.amount, 0);
  const balance = totalIn - totalOut;

  const projection = useProjection(balance, pot.repeat_amount, pot.repeat_interval_days, pot.repeat_start_date);
  const status = computeStatus(balance, projection);

  const canEdit = permission === "owner" || permission === "editor" || permission === "scoped_editor";
  const isOwner = permission === "owner";

  return (
    <div className="surface-playful min-h-screen">
      <div className="mx-auto max-w-md px-4 py-6">
        {/* Header */}
        <div className="mb-6 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-foreground transition-colors">
            <ArrowLeft className="h-4 w-4" />
            New jar
          </Link>
          <div className="rounded-full glass px-3 py-1 text-xs font-bold uppercase tracking-wide text-muted-foreground">
            {permission}
          </div>
        </div>

        {/* Title */}
        <motion.h1
          initial={{ y: -10, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          className="mb-2 text-center text-3xl font-black text-gradient"
        >
          {pot.name}
        </motion.h1>
        <p className="mb-6 text-center text-sm font-medium text-muted-foreground">
          {pot.currency} · Shared money pot
        </p>

        {/* Jar */}
        <motion.div
          initial={{ scale: 0.9, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 120, damping: 14 }}
          className="mb-6"
        >
          <JarVisualization
            balance={balance}
            target={projection ? balance + projection.owed : null}
            status={status}
            currencySymbol={pot.currency_symbol}
          />
        </motion.div>

        {/* Status card */}
        <motion.div
          initial={{ y: 20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.1 }}
          className="mb-6 rounded-3xl glass-strong p-5 text-center"
        >
          {status === "funded" && (
            <>
              <div className="text-lg font-bold" style={{ color: "var(--color-state-funded)" }}>
                All good
              </div>
              <p className="text-sm text-muted-foreground">The jar is funded for upcoming payments.</p>
            </>
          )}
          {status === "low" && projection && (
            <>
              <div className="text-lg font-bold" style={{ color: "var(--color-state-low)" }}>
                Running low
              </div>
              <p className="text-sm text-muted-foreground">
                You owe {formatCurrency(pot.currency_symbol, projection.owed)} by {projection.nextPaymentDate}.
              </p>
            </>
          )}
          {status === "owe" && (
            <>
              <div className="text-lg font-bold" style={{ color: "var(--color-state-owe)" }}>
                Top up needed
              </div>
              <p className="text-sm text-muted-foreground">
                The jar is short {formatCurrency(pot.currency_symbol, Math.abs(balance))}.
              </p>
            </>
          )}
        </motion.div>

        {/* Quick stats */}
        <div className="mb-6 grid grid-cols-2 gap-4">
          <Card className="glass rounded-3xl border-0">
            <CardContent className="p-4 text-center">
              <div className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Money In</div>
              <div className="number-tabular text-2xl font-black" style={{ color: "var(--color-money-in)" }}>
                {formatCurrency(pot.currency_symbol, totalIn)}
              </div>
            </CardContent>
          </Card>
          <Card className="glass rounded-3xl border-0">
            <CardContent className="p-4 text-center">
              <div className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Money Out</div>
              <div className="number-tabular text-2xl font-black" style={{ color: "var(--color-money-out)" }}>
                {formatCurrency(pot.currency_symbol, totalOut)}
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Add entry CTA */}
        {canEdit && (
          <motion.div whileTap={{ scale: 0.98 }} className="mb-6">
            <Button
              onClick={() => setShowEntryForm((s) => !s)}
              className="btn-jar h-16 w-full text-xl"
            >
              <Plus className="h-6 w-6" />
              {showEntryForm ? "Close" : "Add entry"}
            </Button>
          </motion.div>
        )}

        <AnimatePresence>
          {showEntryForm && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="mb-6 overflow-hidden"
            >
              <EntryForm
                people={people}
                currencySymbol={pot.currency_symbol}
                submitLabel="Add to jar"
                onCancel={() => setShowEntryForm(false)}
                onSubmit={(values) => createEntryMutation.mutate(values)}
              />
            </motion.div>
          )}
        </AnimatePresence>

        {/* Sections */}
        <div className="space-y-4">
          <Section
            title="Ledger"
            icon={<ChevronDown className="h-4 w-4" />}
            expanded={expandedSections.ledger}
            onToggle={() => setExpandedSections((s) => ({ ...s, ledger: !s.ledger }))}
          >
            <div className="space-y-3">
              {entries.length === 0 && (
                <p className="py-6 text-center text-sm text-muted-foreground">No entries yet. Add the first one!</p>
              )}
              {entries.map((entry) => (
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
          </Section>

          {isOwner && (
            <>
              <Section
                title="People"
                icon={<Users className="h-4 w-4" />}
                expanded={expandedSections.people}
                onToggle={() => setExpandedSections((s) => ({ ...s, people: !s.people }))}
              >
                <PeopleManager people={people} onSave={(p) => upsertPersonMutation.mutate(p)} />
              </Section>

              <Section
                title="Share"
                icon={<Share2 className="h-4 w-4" />}
                expanded={expandedSections.share}
                onToggle={() => setExpandedSections((s) => ({ ...s, share: !s.share }))}
              >
                <ShareManager
                  links={links}
                  people={people}
                  potToken={token}
                  onCreate={(l) => createShareLinkMutation.mutate(l)}
                  onRevoke={(id) => revokeShareLinkMutation.mutate(id)}
                />
              </Section>

              <Section
                title="Settings"
                icon={<Settings className="h-4 w-4" />}
                expanded={expandedSections.settings}
                onToggle={() => setExpandedSections((s) => ({ ...s, settings: !s.settings }))}
              >
                <SettingsForm pot={pot} people={people} onSave={(s) => updateSettingsMutation.mutate(s)} />
              </Section>
            </>
          )}
        </div>
      </div>

      {/* Edit entry dialog */}
      <Dialog open={!!editingEntryId} onOpenChange={(open) => !open && setEditingEntryId(null)}>
        <DialogContent className="glass-strong rounded-3xl border-0 sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-xl font-black">Edit entry</DialogTitle>
          </DialogHeader>
          {editingEntryId && (
            <EntryForm
              people={people}
              currencySymbol={pot.currency_symbol}
              submitLabel="Save changes"
              onCancel={() => setEditingEntryId(null)}
              defaultDirection={entries.find((e) => e.id === editingEntryId)?.direction}
              onSubmit={(values) => updateEntryMutation.mutate({ id: editingEntryId, ...values })}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Section({
  title,
  icon,
  expanded,
  onToggle,
  children,
}: {
  title: string;
  icon: React.ReactNode;
  expanded: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="glass rounded-3xl overflow-hidden">
      <button
        onClick={onToggle}
        className="flex w-full items-center justify-between px-5 py-4 text-left font-bold"
      >
        <span className="flex items-center gap-2">
          {icon}
          {title}
        </span>
        <motion.div animate={{ rotate: expanded ? 180 : 0 }} transition={{ duration: 0.2 }}>
          <ChevronDown className="h-5 w-5 text-muted-foreground" />
        </motion.div>
      </button>
      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden"
          >
            <div className="px-5 pb-5">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function EntryRow({
  entry,
  people,
  currencySymbol,
  canEdit,
  onEdit,
  onDelete,
}: {
  entry: { id: string; direction: "in" | "out"; amount: number; person_id: string | null; entry_date: string; note: string | null };
  people: Person[];
  currencySymbol: string;
  canEdit: boolean;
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
      className="flex items-center justify-between rounded-2xl glass-strong p-3"
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span
            className="rounded-full px-2 py-0.5 text-xs font-bold"
            style={{
              background: isIn ? "var(--color-money-in)" : "var(--color-money-out)",
              color: "white",
            }}
          >
            {isIn ? "IN" : "OUT"}
          </span>
          <span className="truncate text-sm font-semibold">{person?.name ?? "Unknown"}</span>
        </div>
        <div className="mt-1 text-xs text-muted-foreground">
          {entry.entry_date} {entry.note ? `· ${entry.note}` : ""}
        </div>
      </div>
      <div className="flex items-center gap-3">
        <div
          className={`number-tabular text-lg font-black ${isIn ? "" : ""}`}
          style={{ color: isIn ? "var(--color-money-in)" : "var(--color-money-out)" }}
        >
          {isIn ? "+" : "-"}
          {formatCurrency(currencySymbol, entry.amount)}
        </div>
        {canEdit && (
          <div className="flex gap-1">
            <Button size="icon" variant="ghost" onClick={onEdit} className="h-8 w-8 rounded-full">
              <Pencil className="h-4 w-4" />
            </Button>
            <Button size="icon" variant="ghost" onClick={onDelete} className="h-8 w-8 rounded-full text-destructive">
              <Trash2 className="h-4 w-4" />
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
        className="flex flex-col gap-2"
      >
        <Input placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} className="rounded-2xl" />
        <Input placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} className="rounded-2xl" />
        <Button type="submit" className="btn-jar-secondary rounded-2xl">
          <Plus className="h-4 w-4" />
          Add person
        </Button>
      </form>
      <div className="space-y-2 pt-2">
        {people.map((p) => (
          <div key={p.id} className="flex items-center justify-between rounded-2xl bg-secondary/50 px-3 py-2">
            <div>
              <div className="font-semibold">{p.name}</div>
              {p.note && <div className="text-xs text-muted-foreground">{p.note}</div>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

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

  return (
    <div className="space-y-4">
      <form onSubmit={handleCreate} className="space-y-3">
        <Input placeholder="Label (e.g. Son - read only)" value={label} onChange={(e) => setLabel(e.target.value)} className="rounded-2xl" />
        <Select value={role} onValueChange={(v) => setRole(v as ShareRole)}>
          <SelectTrigger className="rounded-2xl">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="viewer">Just look</SelectItem>
            <SelectItem value="editor">Add and edit</SelectItem>
            <SelectItem value="scoped_editor">Only certain people</SelectItem>
          </SelectContent>
        </Select>
        {role === "scoped_editor" && (
          <div className="space-y-2 rounded-2xl bg-secondary/40 p-3">
            <div className="text-xs font-bold uppercase text-muted-foreground">Can edit entries for:</div>
            {people.map((p) => (
              <label key={p.id} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={allowedPersonIds.includes(p.id)}
                  onChange={(e) =>
                    setAllowedPersonIds((prev) => (e.target.checked ? [...prev, p.id] : prev.filter((id) => id !== p.id)))
                  }
                  className="rounded border-muted"
                />
                {p.name}
              </label>
            ))}
          </div>
        )}
        <Button type="submit" className="btn-jar-secondary w-full rounded-2xl">
          <Share2 className="h-4 w-4" />
          Create share link
        </Button>
      </form>

      <div className="space-y-2">
        {links
          .filter((l) => !l.revoked)
          .map((l) => {
            const url = `${baseUrl}/p/${potToken}?link=${l.id}`;
            return (
              <div key={l.id} className="rounded-2xl glass-strong p-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-semibold">{l.label ?? "Link"}</div>
                    <div className="text-xs capitalize text-muted-foreground">{l.role.replace("_", " ")}</div>
                  </div>
                  <Button size="sm" variant="destructive" onClick={() => onRevoke(l.id)} className="rounded-xl">
                    Revoke
                  </Button>
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <Input readOnly value={url} className="rounded-xl text-xs" />
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      navigator.clipboard.writeText(url);
                      toast.success("Copied to clipboard");
                    }}
                    className="rounded-xl whitespace-nowrap"
                  >
                    Copy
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
  const [repeatStartDate, setRepeatStartDate] = useState(pot.repeat_start_date ?? new Date().toISOString().split("T")[0]);
  const [repeatPersonId, setRepeatPersonId] = useState(pot.repeat_person_id ?? "");

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label>Pot name</Label>
        <Input value={name} onChange={(e) => setName(e.target.value)} className="rounded-2xl" />
      </div>

      <div className="flex items-center justify-between rounded-2xl glass-strong p-3">
        <div>
          <div className="font-semibold">Repeating payment</div>
          <div className="text-xs text-muted-foreground">Track when the jar will run dry</div>
        </div>
        <Switch checked={enabled} onCheckedChange={setEnabled} />
      </div>

      {enabled && (
        <div className="space-y-3 rounded-2xl bg-secondary/40 p-3">
          <div className="space-y-2">
            <Label>Amount per payment</Label>
            <Input type="number" step="0.01" min="0" value={repeatAmount} onChange={(e) => setRepeatAmount(e.target.value)} className="rounded-2xl" />
          </div>
          <div className="space-y-2">
            <Label>Every (days)</Label>
            <Input type="number" min="1" value={repeatIntervalDays} onChange={(e) => setRepeatIntervalDays(e.target.value)} className="rounded-2xl" />
          </div>
          <div className="space-y-2">
            <Label>First payment date</Label>
            <Input type="date" value={repeatStartDate} onChange={(e) => setRepeatStartDate(e.target.value)} className="rounded-2xl" />
          </div>
          <div className="space-y-2">
            <Label>Paid to</Label>
            <Select value={repeatPersonId} onValueChange={setRepeatPersonId}>
              <SelectTrigger className="rounded-2xl">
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
