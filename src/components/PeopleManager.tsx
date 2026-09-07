import { Button, Card, Empty, Form, Input, Typography } from "antd";
import { Plus } from "lucide-react";
import type { PersonDraft } from "@/lib/jar-types";
import type { Person } from "@/lib/pots.server";

interface PeopleManagerProps {
  people: Person[];
  onSave: (person: PersonDraft) => void;
}

export function PeopleManager({ people, onSave }: PeopleManagerProps) {
  const [form] = Form.useForm<{ name: string; note?: string }>();

  return (
    <div className="space-y-4">
      <Card size="small">
        <Form
          form={form}
          layout="vertical"
          requiredMark={false}
          onFinish={(values) => {
            const name = values.name.trim();
            if (!name) return;
            onSave({ name, note: values.note?.trim() || undefined });
            form.resetFields();
          }}
        >
          <Form.Item name="name" label="Name" rules={[{ required: true, message: "A name" }]}>
            <Input size="large" placeholder="Name" />
          </Form.Item>
          <Form.Item name="note" label="Note (optional)">
            <Input size="large" placeholder="Optional" />
          </Form.Item>
          <Button type="primary" htmlType="submit" size="large" block icon={<Plus size={16} />}>
            Add person
          </Button>
        </Form>
      </Card>

      {people.length === 0 ? (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description="People you add here show up on entries as who money is for, or who it came from."
        />
      ) : (
        <div className="space-y-2">
          {people.map((p) => (
            <div
              key={p.id}
              className="rounded-2xl px-4 py-3"
              style={{ background: "var(--color-card)" }}
            >
              <Typography.Text strong className="block">
                {p.name}
              </Typography.Text>
              {p.note && (
                <Typography.Text type="secondary" className="text-xs">
                  {p.note}
                </Typography.Text>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
