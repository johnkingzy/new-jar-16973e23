import { useState } from "react";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Person } from "@/lib/pots.server";

interface EntryFormProps {
  people: Person[];
  currencySymbol: string;
  onSubmit: (values: {
    direction: "in" | "out";
    amount: number;
    personId: string;
    entryDate: string;
    note?: string | undefined;
  }) => void;
  onCancel?: () => void;
  submitLabel?: string | undefined;
  defaultDirection?: "in" | "out" | undefined;
}

export function EntryForm({
  people,
  currencySymbol,
  onSubmit,
  onCancel,
  submitLabel = "Add entry",
  defaultDirection = "in",
}: EntryFormProps) {
  const [direction, setDirection] = useState<"in" | "out">(defaultDirection);
  const [amount, setAmount] = useState("");
  const [personId, setPersonId] = useState(people[0]?.id ?? "");
  const [entryDate, setEntryDate] = useState(new Date().toISOString().split("T")[0]);
  const [note, setNote] = useState("");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseFloat(amount);
    if (!amount || Number.isNaN(parsed) || parsed <= 0) return;
    if (!personId) return;
    const values: { direction: "in" | "out"; amount: number; personId: string; entryDate: string; note?: string } = {
      direction,
      amount: parsed,
      personId,
      entryDate,
    };
    if (note.trim()) values.note = note.trim();
    onSubmit(values);
    setAmount("");
    setNote("");
  };

  return (
    <form onSubmit={handleSubmit} className="glass-strong rounded-3xl p-5 space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => setDirection("in")}
          className={`rounded-2xl py-4 text-lg font-bold transition-all duration-200 ${
            direction === "in"
              ? "bg-[var(--color-money-in)] text-white shadow-lg scale-105"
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
              ? "bg-[var(--color-money-out)] text-white shadow-lg scale-105"
              : "bg-secondary text-secondary-foreground hover:bg-muted"
          }`}
        >
          Money Out
        </button>
      </div>

      <div className="space-y-2">
        <Label htmlFor="amount" className="text-base font-semibold">
          Amount ({currencySymbol})
        </Label>
        <div className="relative">
          <span className="absolute left-4 top-1/2 -translate-y-1/2 text-xl font-bold text-muted-foreground">
            {currencySymbol}
          </span>
          <Input
            id="amount"
            type="number"
            step="0.01"
            min="0.01"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="h-14 rounded-2xl pl-10 text-xl font-bold"
            placeholder="0.00"
          />
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="person" className="text-base font-semibold">
          For / From
        </Label>
        <Select value={personId} onValueChange={setPersonId} required>
          <SelectTrigger className="h-14 rounded-2xl text-base">
            <SelectValue placeholder="Select a person" />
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
          className="h-14 rounded-2xl text-base"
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
          className="h-12 rounded-2xl text-base"
          placeholder="e.g. Cleaner payment"
        />
      </div>

      <div className="flex gap-3 pt-2">
        {onCancel && (
          <Button type="button" variant="secondary" onClick={onCancel} className="flex-1 rounded-2xl h-14 text-base">
            Cancel
          </Button>
        )}
        <motion.div className="flex-1" whileTap={{ scale: 0.97 }}>
          <Button type="submit" className="btn-jar w-full h-14 text-lg">
            {submitLabel}
          </Button>
        </motion.div>
      </div>
    </form>
  );
}
