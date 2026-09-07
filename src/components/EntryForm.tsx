import { useState } from "react";
import dayjs, { type Dayjs } from "dayjs";
import { Button, DatePicker, Form, Input, InputNumber, Segmented, Select, Switch } from "antd";
import { Repeat, UserPlus } from "lucide-react";
import { todayISO } from "@/lib/jar-format";
import type { RecurrenceDraft } from "@/lib/jar-types";
import { FREQUENCY_LABEL, RECURRENCE_FREQUENCIES, type RecurrenceFrequency } from "@/lib/recurrence";
import type { Person } from "@/lib/pots.server";

const ADD_PERSON = "__add_person__";
const DATE_FORMAT = "YYYY-MM-DD";

type EntryFormValues = {
  direction: "in" | "out";
  amount: number;
  personId: string;
  entryDate: string;
  note: string;
  recurrence?: RecurrenceDraft | undefined;
};

/** What the antd form holds, before it's turned into the payload above. */
type FormShape = {
  direction: "in" | "out";
  amount: number | null;
  personId: string;
  entryDate: Dayjs;
  note?: string;
  repeats: boolean;
  frequency: RecurrenceFrequency;
  endDate?: Dayjs | null;
};

interface EntryFormProps {
  people: Person[];
  currencySymbol: string;
  onSubmit: (values: EntryFormValues) => void;
  onCancel?: () => void;
  onAddPerson?: (() => void) | undefined;
  submitLabel?: string | undefined;
  defaultDirection?: "in" | "out" | undefined;
  /** Hide the In/Out switcher (used when the direction is already fixed). */
  lockDirection?: boolean | undefined;
  /**
   * Offer the repeat switch. Off when editing: an entry that already happened is a
   * payment, and turning it into a schedule after the fact is a different thing.
   */
  allowRecurring?: boolean | undefined;
  initialValues?:
    | {
        amount?: number | undefined;
        personId?: string | undefined;
        entryDate?: string | undefined;
        note?: string | undefined;
      }
    | undefined;
}

export function EntryForm({
  people,
  currencySymbol,
  onSubmit,
  onCancel,
  onAddPerson,
  submitLabel = "Add entry",
  defaultDirection = "in",
  lockDirection = false,
  allowRecurring = false,
  initialValues,
}: EntryFormProps) {
  const [form] = Form.useForm<FormShape>();
  const [direction, setDirection] = useState<"in" | "out">(defaultDirection);
  const [repeats, setRepeats] = useState(false);

  const isIn = direction === "in";
  const moneyColor = isIn ? "var(--color-money-in)" : "var(--color-money-out)";

  const handleFinish = (values: FormShape) => {
    if (values.amount == null || values.amount <= 0) return;
    const recurring = allowRecurring && values.repeats;
    const endDate = values.endDate?.format(DATE_FORMAT);

    onSubmit({
      direction: values.direction,
      amount: values.amount,
      personId: values.personId,
      entryDate: values.entryDate.format(DATE_FORMAT),
      note: values.note?.trim() ?? "",
      ...(recurring
        ? {
            recurrence: {
              frequency: values.frequency,
              ...(endDate ? { endDate } : {}),
            },
          }
        : {}),
    });

    if (!initialValues) {
      form.resetFields(["amount", "note", "repeats", "endDate"]);
      setRepeats(false);
    }
  };

  return (
    <Form<FormShape>
      form={form}
      layout="vertical"
      requiredMark={false}
      onFinish={handleFinish}
      initialValues={{
        direction: defaultDirection,
        amount: initialValues?.amount !== undefined ? initialValues.amount / 100 : null,
        personId: initialValues?.personId ?? people[0]?.id,
        entryDate: dayjs(initialValues?.entryDate ?? todayISO()),
        note: initialValues?.note ?? "",
        repeats: false,
        frequency: "monthly" as RecurrenceFrequency,
        endDate: null,
      }}
    >
      {!lockDirection && (
        <Form.Item name="direction">
          <Segmented
            block
            size="large"
            value={direction}
            onChange={(value) => setDirection(value as "in" | "out")}
            options={[
              { label: "Money In", value: "in" },
              { label: "Money Out", value: "out" },
            ]}
          />
        </Form.Item>
      )}

      <Form.Item
        name="amount"
        label="Amount"
        rules={[{ required: true, message: "How much?" }]}
      >
        <InputNumber<number>
          size="large"
          min={0.01}
          step={0.01}
          precision={2}
          autoFocus
          placeholder="0.00"
          prefix={<span style={{ color: moneyColor, fontWeight: 700 }}>{currencySymbol}</span>}
          style={{ width: "100%", fontWeight: 700 }}
        />
      </Form.Item>

      <Form.Item
        name="personId"
        label="For / from"
        rules={[{ required: true, message: "Who is this for?" }]}
      >
        <Select
          size="large"
          placeholder="Select a person"
          onChange={(value) => {
            if (value === ADD_PERSON) {
              form.setFieldValue("personId", initialValues?.personId ?? people[0]?.id);
              onAddPerson?.();
            }
          }}
          options={[
            ...people.map((p) => ({ label: p.name, value: p.id })),
            ...(onAddPerson
              ? [
                  {
                    value: ADD_PERSON,
                    label: (
                      <span className="flex items-center gap-2 font-semibold">
                        <UserPlus size={14} /> Add a person
                      </span>
                    ),
                  },
                ]
              : []),
          ]}
        />
      </Form.Item>

      <Form.Item
        name="entryDate"
        label={repeats ? "First one on" : "Date"}
        rules={[{ required: true, message: "Pick a date" }]}
      >
        <DatePicker size="large" format={DATE_FORMAT} allowClear={false} style={{ width: "100%" }} />
      </Form.Item>

      <Form.Item name="note" label="Note (optional)">
        <Input size="large" placeholder="e.g. Cleaner payment" maxLength={200} />
      </Form.Item>

      {allowRecurring && (
        <div
          className="mb-4 space-y-3 rounded-2xl p-3"
          style={{ background: "var(--color-secondary)" }}
        >
          <Form.Item name="repeats" valuePropName="checked" noStyle>
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 font-semibold">
                  <Repeat size={15} />
                  This repeats
                </div>
                <div className="text-xs opacity-70">
                  {isIn ? "Money that keeps coming in" : "A payment that keeps going out"}, like
                  rent or a salary.
                </div>
              </div>
              <Switch
                checked={repeats}
                onChange={(checked) => {
                  setRepeats(checked);
                  form.setFieldValue("repeats", checked);
                }}
              />
            </div>
          </Form.Item>

          {repeats && (
            <>
              <Form.Item name="frequency" label="How often" style={{ marginBottom: 12 }}>
                <Select
                  size="large"
                  options={RECURRENCE_FREQUENCIES.map((f) => ({
                    label: FREQUENCY_LABEL[f],
                    value: f,
                  }))}
                />
              </Form.Item>
              <Form.Item
                name="endDate"
                label="Until (optional)"
                style={{ marginBottom: 4 }}
                extra="Each one is added to the jar on its date. The next is shown under Upcoming until then, and pausing or stopping it never touches what's already gone through."
              >
                <DatePicker size="large" format={DATE_FORMAT} style={{ width: "100%" }} />
              </Form.Item>
            </>
          )}
        </div>
      )}

      <div className="flex gap-2">
        {onCancel && (
          <Button size="large" onClick={onCancel} block>
            Cancel
          </Button>
        )}
        <Button
          size="large"
          type="primary"
          htmlType="submit"
          block
          style={
            lockDirection
              ? {
                  background: moneyColor,
                  color: isIn
                    ? "var(--color-money-in-foreground)"
                    : "var(--color-money-out-foreground)",
                  fontWeight: 700,
                }
              : { fontWeight: 700 }
          }
        >
          {submitLabel}
        </Button>
      </div>
    </Form>
  );
}
