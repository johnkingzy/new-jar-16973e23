import { useMemo } from "react";
import { Button, Form, Input, Select, Switch } from "antd";
import type { PotSettings, PotSettingsDraft } from "@/lib/jar-types";

const COMMON_TIMEZONES = [
  "UTC",
  "America/Vancouver",
  "America/Los_Angeles",
  "America/Denver",
  "America/Chicago",
  "America/Toronto",
  "America/New_York",
  "Europe/London",
  "Europe/Paris",
  "Europe/Berlin",
  "Africa/Lagos",
  "Asia/Dubai",
  "Asia/Kolkata",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Sydney",
  "Pacific/Auckland",
];

interface SettingsFormProps {
  pot: PotSettings;
  /** Shown read-only. Currency is chosen when the jar is created. */
  currency?: string | undefined;
  onSave: (settings: PotSettingsDraft) => void;
}

export function SettingsForm({ pot, currency, onSave }: SettingsFormProps) {
  const initialTz = pot.timezone ?? "UTC";
  const initialPersonReq = pot.personRequired ?? true;

  const [form] = Form.useForm<{
    name: string;
    timezone: string;
    personRequired: boolean;
  }>();
  const name = Form.useWatch("name", form) ?? pot.name;
  const timezone = Form.useWatch("timezone", form) ?? initialTz;
  const personRequired = Form.useWatch("personRequired", form) ?? initialPersonReq;
  const trimmed = name.trim();

  const timezoneOptions = useMemo(() => {
    const set = new Set<string>(COMMON_TIMEZONES);
    set.add(initialTz);
    if (typeof Intl !== "undefined") {
      try {
        const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
        if (local) set.add(local);
      } catch {
        // ignore
      }
    }
    return [...set].sort().map((tz) => ({ label: tz, value: tz }));
  }, [initialTz]);

  const dirty =
    (Boolean(trimmed) && trimmed !== pot.name) ||
    timezone !== initialTz ||
    personRequired !== initialPersonReq;

  return (
    <Form
      className="people-page"
      form={form}
      layout="vertical"
      requiredMark={false}
      initialValues={{
        name: pot.name,
        timezone: initialTz,
        personRequired: initialPersonReq,
      }}
      onFinish={(values) => {
        const nextName = values.name.trim();
        if (!nextName) return;
        const patch: PotSettingsDraft = {};
        if (nextName !== pot.name) patch.name = nextName;
        if (values.timezone !== initialTz) patch.timezone = values.timezone;
        if (values.personRequired !== initialPersonReq) {
          patch.personRequired = values.personRequired;
        }
        if (Object.keys(patch).length === 0) return;
        onSave(patch);
      }}
    >
      <Form.Item
        className="settings-name"
        name="name"
        label="Name"
        rules={[{ required: true, message: "The jar needs a name" }]}
      >
        <Input />
      </Form.Item>

      <Form.Item
        name="timezone"
        label="Time zone"
        extra="Used for 'today', repeats, and upcoming items."
      >
        <Select showSearch size="large" options={timezoneOptions} />
      </Form.Item>

      <Form.Item
        name="personRequired"
        valuePropName="checked"
        extra="Keep on for jars about who sent or received money. Turn off for pot-to-pot planning."
      >
        <div className="flex items-center justify-between gap-3 rounded-2xl p-3" style={{ background: "var(--color-secondary)" }}>
          <div className="min-w-0">
            <div className="font-semibold">Entries need a person</div>
            <div className="text-sm text-muted-foreground">
              Ask for a person on every drop in and take out.
            </div>
          </div>
          <Switch
            checked={personRequired}
            onChange={(checked) => form.setFieldValue("personRequired", checked)}
          />
        </div>
      </Form.Item>

      {currency && (
        <p className="jar-empty mb-4">Currency is {currency}. That's set when the jar is opened.</p>
      )}

      <Button type="primary" htmlType="submit" size="large" disabled={!trimmed || !dirty}>
        Save settings
      </Button>
    </Form>
  );
}
