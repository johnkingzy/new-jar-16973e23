import { useState } from "react";
import { motion } from "framer-motion";
import { UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Person } from "@/lib/pots.server";

const ADD_PERSON = "__add_person__";

interface EntryFormProps {
  people: Person[];
  currencySymbol: string;
  onSubmit: (values: {
    direction: "in" | "out";
    amount: number;
    personId: string;
    entryDate: string;
    note: string;
  }) => void;
  onCancel?: () => void;
  onAddPerson?: (() => void) | undefined;
  submitLabel?: string | undefined;
  defaultDirection?: "in" | "out" | undefined;
  /** Hide the In/Out switcher (used when the direction is already fixed). */
  lockDirection?: boolean | undefined;
  initialValues?:
    | {
        amount?: number | undefined;
        personId?: string | undefined;
        entryDate?: string | undefined;
        note?: string | undefined;
      }
    | undefined;
}

export function EntryForm({
  people,
  currencySymbol,
  onSubmit,
  onCancel,
  onAddPerson,
  submitLabel = "Add entry",
  defaultDirection = "in",
  lockDirection = false,
  initialValues,
}: EntryFormProps) {
  const [direction, setDirection] = useState<"in" | "out">(defaultDirection);
  const [amount, setAmount] = useState(
    initialValues?.amount !== undefined ? (initialValues.amount / 100).toFixed(2) : "",
  );
  const [personId, setPersonId] = useState(initialValues?.personId ?? people[0]?.id ?? "");
  const [entryDate, setEntryDate] = useState(
    () => initialValues?.entryDate ?? new Date().toISOString().slice(0, 10),
  );
  const [note, setNote] = useState(initialValues?.note ?? "");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseFloat(amount);
    if (!amount || Number.isNaN(parsed) || parsed <= 0) return;
    if (!personId) return;
    onSubmit({
      direction,
      amount: parsed,
      personId,
      entryDate,
      note: note.trim(),
    });
    if (!initialValues) {
      setAmount("");
      setNote("");
    }
  };

  return (
    <form onSubmit={handleSubmit} className="glass-strong w-full min-w-0 space-y-4 rounded-3xl p-4 sm:p-5">
      {!lockDirection && (
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => setDirection("in")}
            className={`rounded-2xl py-4 text-lg font-bold transition-all duration-200 ${
              direction === "in"
                ? "bg-[var(--color-money-in)] text-[var(--color-money-in-foreground)] shadow-lg"
                : "bg-secondary text-secondary-foreground hover:bg-muted"
            }`}
          >
            Money In
          </button>
          <button
            type="button"
            onClick={() => setDirection("out")}
            className={`rounded-2xl py-4 text-lg font-bold transition-all duration-200 ${
              direction === "out"
                ? "bg-[var(--color-money-out)] text-[var(--color-money-out-foreground)] shadow-lg"
                : "bg-secondary text-secondary-foreground hover:bg-muted"
            }`}
          >
            Money Out
          </button>
        </div>
      )}

      {lockDirection && (
        <div
          className="flex items-center justify-between rounded-2xl px-4 py-3"
          style={{
            background: direction === "in" ? "var(--color-money-in)" : "var(--color-money-out)",
            color:
              direction === "in"
                ? "var(--color-money-in-foreground)"
                : "var(--color-money-out-foreground)",
          }}
        >
          <span className="text-sm font-bold uppercase tracking-widest">
            {direction === "in" ? "Money in" : "Money out"}
          </span>
        </div>
      )}

      <div className="space-y-2">
        <Label htmlFor="amount" className="text-base font-semibold">
          Amount ({currencySymbol})
        </Label>
        <div className="relative w-full min-w-0">
          <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-xl font-bold text-muted-foreground">
            {currencySymbol}
          </span>
          <Input
            id="amount"
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0.01"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="h-14 w-full min-w-0 rounded-2xl pl-10 text-xl font-bold"
            placeholder="0.00"
          />
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="person" className="text-base font-semibold">
          For / From
        </Label>
        <Select
          value={personId}
          onValueChange={(value) => {
            if (value === ADD_PERSON) {
              onAddPerson?.();
              return;
            }
            setPersonId(value);
          }}
        >
          <SelectTrigger className="h-14 w-full min-w-0 rounded-2xl text-base">
            <SelectValue placeholder="Select a person" />
          </SelectTrigger>
          <SelectContent>
            {people.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                {p.name}
              </SelectItem>
            ))}
            {onAddPerson && (
              <SelectItem value={ADD_PERSON} className="font-semibold text-primary">
                <span className="flex items-center gap-2">
                  <UserPlus className="h-4 w-4" />
                  Add a person
                </span>
              </SelectItem>
            )}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-2">
        <Label htmlFor="date" className="text-base font-semibold">
          Date
        </Label>
        <Input
          id="date"
          type="date"
          required
          value={entryDate}
          onChange={(e) => setEntryDate(e.target.value)}
          className="h-14 w-full min-w-0 rounded-2xl text-base"
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="note" className="text-base font-semibold">
          Note (optional)
        </Label>
        <Input
          id="note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="h-12 w-full min-w-0 rounded-2xl text-base"
          placeholder="e.g. Cleaner payment"
        />
      </div>

      <div className="flex gap-3 pt-2">
        {onCancel && (
          <Button type="button" variant="secondary" onClick={onCancel} className="h-14 flex-1 rounded-2xl text-base">
            Cancel
          </Button>
        )}
        <motion.div className="flex-1" whileTap={{ scale: 0.97 }}>
          <Button type="submit" className="btn-jar h-14 w-full text-lg">
            {submitLabel}
          </Button>
        </motion.div>
      </div>
    </form>
  );
}
