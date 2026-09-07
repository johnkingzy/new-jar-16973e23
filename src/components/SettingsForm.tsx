import { Button, Card, Form, Input, Typography } from "antd";
import type { PotSettings, PotSettingsDraft } from "@/lib/jar-types";

interface SettingsFormProps {
  pot: PotSettings;
  /** Shown read-only. Currency is chosen when the jar is created. */
  currency?: string | undefined;
  onSave: (settings: PotSettingsDraft) => void;
}

/**
 * Just the name now. The old "repeating payment" block described one fixed
 * outgoing per jar and never produced an actual entry; repeats live on entries
 * instead, where they can be money in as easily as money out.
 */
export function SettingsForm({ pot, currency, onSave }: SettingsFormProps) {
  const [form] = Form.useForm<{ name: string }>();
  const name = Form.useWatch("name", form) ?? pot.name;
  const trimmed = name.trim();

  return (
    <Form
      form={form}
      layout="vertical"
      requiredMark={false}
      initialValues={{ name: pot.name }}
      onFinish={(values) => {
        const next = values.name.trim();
        if (!next || next === pot.name) return;
        onSave({ name: next });
      }}
    >
      <Card size="small" className="mb-4">
        <Form.Item
          name="name"
          label="Jar name"
          rules={[{ required: true, message: "The jar needs a name" }]}
        >
          <Input size="large" />
        </Form.Item>
        {currency && (
          <Typography.Paragraph type="secondary" className="mb-0 text-xs">
            Currency is {currency}. That's set when the jar is created.
          </Typography.Paragraph>
        )}
      </Card>

      <Card size="small" className="mb-4">
        <Typography.Text strong className="block">
          Repeating money
        </Typography.Text>
        <Typography.Paragraph type="secondary" className="mb-0 mt-1 text-xs">
          Set up on the entry itself: add a Money In or Money Out, switch on "This repeats" and pick
          how often. The next one always shows under Upcoming, and lands in the jar on its date.
        </Typography.Paragraph>
      </Card>

      <Button
        type="primary"
        htmlType="submit"
        size="large"
        block
        disabled={!trimmed || trimmed === pot.name}
      >
        Save settings
      </Button>
    </Form>
  );
}
