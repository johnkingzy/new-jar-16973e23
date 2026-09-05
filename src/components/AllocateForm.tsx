import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatCurrency, todayISO } from "@/lib/jar-format";
import type { PotNode } from "@/lib/jar-types";

interface AllocateFormProps {
  children: PotNode[];
  defaultToPotId?: string | undefined;
  currencySymbol: string;
  available: number;
  pending: boolean;
  onCancel: () => void;
  onSubmit: (values: { toPotId: string; amount: number; entryDate: string; note?: string }) => void;
}

export function AllocateForm({
  children,
  defaultToPotId,
  currencySymbol,
  available,
  pending,
  onCancel,
  onSubmit,
}: AllocateFormProps) {
  const [toPotId, setToPotId] = useState(defaultToPotId ?? children[0]?.id ?? "");
  const [amount, setAmount] = useState("");
  const [entryDate, setEntryDate] = useState(todayISO());
  const [note, setNote] = useState("");

  const value = Number.parseFloat(amount);
  const valid = toPotId && Number.isFinite(value) && value > 0;

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid || pending) return;
        onSubmit({ toPotId, amount: value, entryDate, ...(note.trim() ? { note: note.trim() } : {}) });
      }}
    >
      <p className="text-sm text-muted-foreground">
        {formatCurrency(currencySymbol, available)} sitting in this jar right now.
      </p>

      <div className="space-y-2">
        <Label>Into</Label>
        <Select value={toPotId} onValueChange={setToPotId}>
          <SelectTrigger className="rounded-2xl">
            <SelectValue placeholder="Pick a sub-jar" />
          </SelectTrigger>
          <SelectContent>
            {children.map((child) => (
              <SelectItem key={child.id} value={child.id}>
                {child.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-2">
        <Label htmlFor="allocate-amount">Amount</Label>
        <Input
          id="allocate-amount"
          inputMode="decimal"
          placeholder="0.00"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          className="rounded-2xl text-lg font-bold"
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="allocate-date">Date</Label>
        <Input
          id="allocate-date"
          type="date"
          value={entryDate}
          onChange={(e) => setEntryDate(e.target.value)}
          className="rounded-2xl"
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="allocate-note">Note (optional)</Label>
        <Input
          id="allocate-note"
          value={note}
          maxLength={200}
          onChange={(e) => setNote(e.target.value)}
          className="rounded-2xl"
        />
      </div>

      <div className="flex gap-2 pt-1">
        <Button type="button" variant="ghost" onClick={onCancel} className="flex-1 rounded-2xl">
          Cancel
        </Button>
        <Button type="submit" disabled={!valid || pending} className="flex-1 rounded-2xl">
          Move money
        </Button>
      </div>
    </form>
  );
}
