import { Button, Form, Input } from "antd";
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
      className="people-page"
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
      <Form.Item
        className="settings-name"
        name="name"
        label="Name"
        rules={[{ required: true, message: "The jar needs a name" }]}
      >
        <Input autoFocus />
      </Form.Item>
      {currency && (
        <p className="jar-empty mb-4">Currency is {currency}. That's set when the jar is opened.</p>
      )}
      <Button
        type="primary"
        htmlType="submit"
        size="large"
        disabled={!trimmed || trimmed === pot.name}
      >
        Save name
      </Button>
    </Form>
  );
}
