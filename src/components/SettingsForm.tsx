import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { todayISO } from "@/lib/jar-format";
import type { PotSettings, PotSettingsDraft } from "@/lib/jar-types";
import type { Person } from "@/lib/pots.server";

interface SettingsFormProps {
  pot: PotSettings;
  people: Person[];
  onSave: (settings: PotSettingsDraft) => void;
}

export function SettingsForm({ pot, people, onSave }: SettingsFormProps) {
  const [name, setName] = useState(pot.name);
  const [enabled, setEnabled] = useState(
    !!pot.repeat_amount && !!pot.repeat_interval_days && !!pot.repeat_start_date,
  );
  const [repeatAmount, setRepeatAmount] = useState(
    pot.repeat_amount != null ? (pot.repeat_amount / 100).toString() : "",
  );
  const [repeatIntervalDays, setRepeatIntervalDays] = useState(
    pot.repeat_interval_days?.toString() ?? "14",
  );
  const [repeatStartDate, setRepeatStartDate] = useState(pot.repeat_start_date ?? todayISO());
  const [repeatPersonId, setRepeatPersonId] = useState(pot.repeat_person_id ?? "");

  return (
    <div className="space-y-4">
      <div className="glass space-y-2 rounded-3xl p-4">
        <Label>Pot name</Label>
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="h-12 rounded-2xl"
        />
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
            <Input
              type="number"
              step="0.01"
              min="0"
              value={repeatAmount}
              onChange={(e) => setRepeatAmount(e.target.value)}
              className="h-12 rounded-2xl"
            />
          </div>
          <div className="space-y-2">
            <Label>Every (days)</Label>
            <Input
              type="number"
              min="1"
              value={repeatIntervalDays}
              onChange={(e) => setRepeatIntervalDays(e.target.value)}
              className="h-12 rounded-2xl"
            />
          </div>
          <div className="space-y-2">
            <Label>First payment date</Label>
            <Input
              type="date"
              value={repeatStartDate}
              onChange={(e) => setRepeatStartDate(e.target.value)}
              className="h-12 rounded-2xl"
            />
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
            repeatAmount: enabled
              ? repeatAmount
                ? Math.round(parseFloat(repeatAmount) * 100)
                : null
              : null,
            repeatIntervalDays: enabled
              ? repeatIntervalDays
                ? parseInt(repeatIntervalDays)
                : null
              : null,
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
