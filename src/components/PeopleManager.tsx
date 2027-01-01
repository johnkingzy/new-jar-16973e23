import { useState } from "react";
import { Button, Form, Input } from "antd";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import type { PersonDraft } from "@/lib/jar-types";
import { personInitials } from "@/components/MiniJar";
import type { Person } from "@/lib/pot-types";

interface PeopleManagerProps {
  people: Person[];
  onSave: (person: PersonDraft) => void;
  onDelete: (personId: string) => void;
  saving?: boolean | undefined;
  deleting?: boolean | undefined;
}

const AVATAR_GRADIENTS = [
  "linear-gradient(135deg, #10b981 0%, #065f46 100%)",
  "linear-gradient(135deg, #3b82f6 0%, #1e3a8a 100%)",
  "linear-gradient(135deg, #f59e0b 0%, #92400e 100%)",
  "linear-gradient(135deg, #ec4899 0%, #831843 100%)",
  "linear-gradient(135deg, #8b5cf6 0%, #4c1d95 100%)",
  "linear-gradient(135deg, #14b8a6 0%, #115e59 100%)",
];

function deterministicGradient(name: string): string {
  const clean = name.trim().toLowerCase();
  if (!clean) return "linear-gradient(135deg, #52525b 0%, #27272a 100%)";
  let hash = 0;
  for (let i = 0; i < clean.length; i++) {
    hash = (hash * 31 + clean.charCodeAt(i)) >>> 0;
  }
  return AVATAR_GRADIENTS[hash % AVATAR_GRADIENTS.length]!;
}

export function PeopleManager({
  people,
  onSave,
  onDelete,
  saving = false,
  deleting = false,
}: PeopleManagerProps) {
  const [form] = Form.useForm<{ name: string; note?: string }>();
  const [editing, setEditing] = useState<Person | null>(null);
  const [removing, setRemoving] = useState<Person | null>(null);
  const typedName = Form.useWatch("name", form) ?? "";
  const live = people.filter((p) => !p.archived);

  const startEdit = (person: Person) => {
    setEditing(person);
    form.setFieldsValue({ name: person.name, note: person.note ?? "" });
  };

  const cancelEdit = () => {
    setEditing(null);
    form.resetFields();
  };

  return (
    <div className="max-w-[640px] space-y-6">
      <div className="machined-card rounded-xl border border-border bg-card p-5">
        <Form
          form={form}
          layout="vertical"
          requiredMark={false}
          onFinish={(values) => {
            const name = values.name.trim();
            if (!name) return;
            onSave({
              ...(editing ? { id: editing.id } : {}),
              name,
              note: values.note?.trim() || undefined,
            });
            form.resetFields();
            setEditing(null);
          }}
        >
          <Form.Item name="name" label="Name" rules={[{ required: true, message: "Enter a name" }]}>
            <Input
              autoFocus
              placeholder="Sam"
              suffix={
                <span
                  aria-hidden
                  style={{ background: deterministicGradient(typedName) }}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-semibold text-white transition-all duration-200"
                >
                  {typedName.trim() ? personInitials(typedName.trim()) : "?"}
                </span>
              }
            />
          </Form.Item>
          <Form.Item name="note" label="Note, if you need one" className="!mb-4">
            <Input placeholder="Pays the cleaner" />
          </Form.Item>
          <div className="flex gap-2">
            {editing && <Button onClick={cancelEdit}>Cancel</Button>}
            <Button
              type="primary"
              loading={saving}
              icon={editing ? <Pencil size={14} /> : <Plus size={14} />}
              onClick={() => form.submit()}
            >
              {editing ? "Save changes" : "Add person"}
            </Button>
          </div>
        </Form>
      </div>

      {live.length === 0 ? (
        <p className="m-0 text-sm text-muted-foreground">
          No people yet. Add someone who puts money in or spends from this jar.
        </p>
      ) : (
        <div className="machined-card overflow-hidden rounded-xl border border-border bg-card">
          <ul className="m-0 list-none divide-y divide-border p-0">
            {live.map((p) => (
              <li
                key={p.id}
                className="flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-accent/60"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    aria-hidden
                    style={{ background: deterministicGradient(p.name) }}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white"
                  >
                    {personInitials(p.name)}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-foreground">{p.name}</div>
                    {p.note && (
                      <span className="mt-0.5 inline-block rounded border border-border bg-secondary px-1.5 py-0.5 text-[11px] text-muted-foreground">
                        {p.note}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    type="text"
                    size="small"
                    aria-label={`Edit ${p.name}`}
                    onClick={() => startEdit(p)}
                    icon={<Pencil size={14} />}
                  />
                  <Button
                    type="text"
                    size="small"
                    danger
                    aria-label={`Remove ${p.name}`}
                    onClick={() => setRemoving(p)}
                    icon={<Trash2 size={14} />}
                  />
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={removing ? `Remove ${removing.name}?` : "Remove this person?"}
        description="Removes them from the list. Existing entries stay in Activity without a name."
        confirmLabel="Remove person"
        destructive
        pending={deleting}
        onConfirm={() => {
          if (!removing) return;
          onDelete(removing.id);
          if (editing?.id === removing.id) cancelEdit();
          setRemoving(null);
        }}
      />
    </div>
  );
}
