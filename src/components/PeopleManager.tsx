import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { PersonDraft } from "@/lib/jar-types";
import type { Person } from "@/lib/pots.server";

interface PeopleManagerProps {
  people: Person[];
  onSave: (person: PersonDraft) => void;
}

export function PeopleManager({ people, onSave }: PeopleManagerProps) {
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
        <Input
          placeholder="Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="h-12 rounded-2xl"
        />
        <Input
          placeholder="Note (optional)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="h-12 rounded-2xl"
        />
        <Button type="submit" className="btn-jar-secondary w-full rounded-2xl">
          <Plus className="h-4 w-4" />
          Add person
        </Button>
      </form>
      <div className="space-y-2">
        {people.map((p) => (
          <div
            key={p.id}
            className="flex items-center justify-between rounded-2xl bg-card px-4 py-3"
          >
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
