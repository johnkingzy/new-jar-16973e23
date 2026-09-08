import { useState } from "react";
import { Button, Card, Empty, Form, Input, Typography } from "antd";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import type { PersonDraft } from "@/lib/jar-types";
import { personInitials } from "@/components/MiniJar";
import type { Person } from "@/lib/pots.server";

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
    <div className="space-y-6">
      <Card size="small">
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
            <Input size="large" placeholder="Name" />
          </Form.Item>
          <Form.Item name="note" label="Note (optional)">
            <Input size="large" placeholder="Optional" />
          </Form.Item>
          <div className="flex gap-2">
            {editing && (
              <Button size="large" onClick={cancelEdit} block>
                Cancel
              </Button>
            )}
            <Button
              type="primary"
              htmlType="submit"
              size="large"
              block
              loading={saving}
              icon={editing ? <Pencil size={16} /> : <Plus size={16} />}
            >
              {editing ? "Save changes" : "Add person"}
            </Button>
          </div>
        </Form>
      </Card>

      {live.length === 0 ? (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description="People you add here show up on entries as who money is for, or who it came from."
        />
      ) : (
        <div className="space-y-2">
          {live.map((p) => (
            <div
              key={p.id}
              className="flex min-w-0 items-center gap-3 rounded-2xl px-4 py-3"
              style={{ background: "var(--color-card)" }}
            >
              <span className="person-coin" aria-hidden>
                {personInitials(p.name)}
              </span>
              <div className="min-w-0 flex-1">
                <Typography.Text strong className="jar-row-title">
                  {p.name}
                </Typography.Text>
                {p.note && (
                  <Typography.Text type="secondary" className="text-xs">
                    {p.note}
                  </Typography.Text>
                )}
              </div>
              <Button
                type="text"
                shape="circle"
                aria-label={`Edit ${p.name}`}
                onClick={() => startEdit(p)}
                icon={<Pencil size={16} />}
              />
              <Button
                type="text"
                shape="circle"
                danger
                aria-label={`Remove ${p.name}`}
                onClick={() => setRemoving(p)}
                icon={<Trash2 size={16} />}
              />
            </div>
          ))}
        </div>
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
