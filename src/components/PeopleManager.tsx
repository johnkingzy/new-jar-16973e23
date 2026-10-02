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
    <div className="people-page">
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
        <Form.Item name="name" label="Name" rules={[{ required: true, message: "A name" }]}>
          <Input size="large" autoFocus placeholder="Sam" />
        </Form.Item>
        <Form.Item name="note" label="Note, if you need one" className="!mb-3">
          <Input size="large" placeholder="Pays the cleaner" />
        </Form.Item>
        <div className="flex gap-2">
          {editing && (
            <Button size="large" onClick={cancelEdit}>
              Cancel
            </Button>
          )}
          <Button
            type="primary"
            size="large"
            loading={saving}
            icon={editing ? <Pencil size={16} /> : <Plus size={16} />}
            onClick={() => form.submit()}
          >
            {editing ? "Save changes" : "Add person"}
          </Button>
        </div>
      </Form>

      {live.length === 0 ? (
        <p className="jar-empty mt-8">Nobody yet. Add the person this jar is for.</p>
      ) : (
        <ul className="paper-list">
          {live.map((p) => (
            <li key={p.id} className="people-row">
              <span className="person-coin" aria-hidden>
                {personInitials(p.name)}
              </span>
              <div className="min-w-0 flex-1">
                <div className="paper-row-name">{p.name}</div>
                {p.note && <div className="paper-row-meta">{p.note}</div>}
              </div>
              <Button
                type="text"
                aria-label={`Edit ${p.name}`}
                onClick={() => startEdit(p)}
                icon={<Pencil size={16} />}
              />
              <Button
                type="text"
                danger
                aria-label={`Remove ${p.name}`}
                onClick={() => setRemoving(p)}
                icon={<Trash2 size={16} />}
              />
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={removing ? `Remove ${removing.name}?` : "Remove this person?"}
        description="They come off the list. Entries already logged stay in the jar, with no name on them."
        confirmLabel="Remove them"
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
