import { useState } from "react";
import dayjs, { type Dayjs } from "dayjs";
import { Button, DatePicker, Form, Input, InputNumber, Segmented, Select, Switch } from "antd";
import { Repeat, UserPlus } from "lucide-react";
import { todayISO } from "@/lib/jar-format";
import type { RecurrenceDraft } from "@/lib/jar-types";
import {
  FREQUENCY_LABEL,
  RECURRENCE_FREQUENCIES,
  type RecurrenceFrequency,
} from "@/lib/recurrence";
import type { Person } from "@/lib/pot-types";

const ADD_PERSON = "__add_person__";

function PersonPicks({
  value,
  onChange,
  options,
  label,
  allowClear = false,
  onAdd,
}: {
  value?: string | undefined;
  onChange?: (value: string | undefined) => void;
  options: { label: string; value: string }[];
  label: string;
  allowClear?: boolean | undefined;
  onAdd?: (() => void) | undefined;
}) {
  return (
    <div className="person-picks" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          className="person-pick"
          data-on={value === option.value}
          onClick={() =>
            onChange?.(allowClear && value === option.value ? undefined : option.value)
          }
        >
          {option.label}
        </button>
      ))}
      {onAdd && (
        <button type="button" className="person-pick" onClick={onAdd}>
          Add a person
        </button>
      )}
    </div>
  );
}
const HERE = "__here__";
const NEW_JAR = "__new__";
const DATE_FORMAT = "YYYY-MM-DD";

type EntryFormValues = {
  direction: "in" | "out";
  amount: number;
  personId?: string | null | undefined;
  entryDate: string;
  note: string;
  recurrence?: RecurrenceDraft | undefined;
  potId?: string | undefined;
  newSubJarName?: string | undefined;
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
  into: string;
  newJarName?: string;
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
  /** Direct children of the open jar, offered as a place to file this entry. */
  subJars?: { id: string; name: string }[] | undefined;
  /** Name of the jar this drawer was opened on. */
  currentJarName?: string | undefined;
  /** Owners can start a new child jar from this form. */
  canCreateJar?: boolean | undefined;
  /** Pre-select a child (Drop in on a sub-jar row). */
  intoPotId?: string | undefined;
  /** Don't let the destination change. */
  lockInto?: boolean | undefined;
  /**
   * Offer the repeat switch. On a new entry this is the first of the series.
   * On an existing one, this payment stays and the next ones follow it.
   */
  allowRecurring?: boolean | undefined;
  /** True when this row was already booked by a repeat, so the switch is hidden. */
  alreadyRepeating?: boolean | undefined;
  /** Editing a live rule: frequency is always on, date is the next occurrence. */
  editRepeat?: boolean | undefined;
  /** Whether a person is required for entries on this jar (default true). */
  personRequired?: boolean | undefined;
  /** Today's YYYY-MM-DD in the jar's timezone. */
  today?: string | undefined;
  initialValues?:
    | {
        amount?: number | undefined;
        personId?: string | undefined;
        entryDate?: string | undefined;
        note?: string | undefined;
        frequency?: RecurrenceFrequency | undefined;
        endDate?: string | null | undefined;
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
  subJars = [],
  currentJarName = "this jar",
  canCreateJar = false,
  intoPotId,
  lockInto = false,
  allowRecurring = false,
  alreadyRepeating = false,
  editRepeat = false,
  personRequired = true,
  today,
  initialValues,
}: EntryFormProps) {
  const [form] = Form.useForm<FormShape>();
  const [direction, setDirection] = useState<"in" | "out">(defaultDirection);
  const [repeats, setRepeats] = useState(editRepeat);
  const into = Form.useWatch("into", form) ?? intoPotId ?? HERE;

  const isIn = direction === "in";
  const moneyColor = isIn ? "var(--color-money-in)" : "var(--color-money-out)";
  const dest = lockInto ? (intoPotId ?? HERE) : into;
  const filingToJar = dest !== HERE;
  const selectedPersonId = Form.useWatch("personId", form) ?? initialValues?.personId;
  const personOptions = people
    .filter((p) => !p.archived || p.id === selectedPersonId)
    .map((p) => ({ label: p.name, value: p.id }));
  if (
    selectedPersonId &&
    selectedPersonId !== ADD_PERSON &&
    !personOptions.some((option) => option.value === selectedPersonId)
  ) {
    personOptions.unshift({ value: selectedPersonId, label: "Unknown" });
  }
  const showWhere = !lockInto && (subJars.length > 0 || (canCreateJar && isIn));
  const intoName =
    (dest !== HERE && dest !== NEW_JAR
      ? subJars.find((child) => child.id === dest)?.name
      : undefined) || currentJarName;

  const handleFinish = (values: FormShape) => {
    if (values.amount == null || values.amount <= 0) return;
    const chosen = lockInto ? (intoPotId ?? HERE) : (values.into ?? HERE);
    const newName = values.newJarName?.trim();
    if (chosen === NEW_JAR && (!newName || direction !== "in")) return;
    const toJar = chosen !== HERE;
    if (!toJar && personRequired && !values.personId) return;
    const recurring = !toJar && (editRepeat || (allowRecurring && values.repeats));
    const endDate = values.endDate?.format(DATE_FORMAT);

    // Use the React state, not the form field: when the In/Out switcher is
    // hidden, antd omits `direction` from onFinish because the item isn't mounted.
    onSubmit({
      direction,
      amount: values.amount,
      ...(toJar ? {} : { personId: values.personId ?? null }),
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
      ...(chosen === NEW_JAR
        ? { newSubJarName: newName }
        : chosen !== HERE
          ? { potId: chosen }
          : {}),
    });

    if (!initialValues) {
      form.resetFields(["amount", "note", "repeats", "endDate", "newJarName"]);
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
        personId:
          initialValues?.personId ??
          (personRequired ? people.find((p) => !p.archived)?.id : undefined),
        entryDate: dayjs(initialValues?.entryDate ?? today ?? todayISO()),
        note: initialValues?.note ?? "",
        repeats: editRepeat,
        frequency: initialValues?.frequency ?? ("monthly" as RecurrenceFrequency),
        endDate: initialValues?.endDate ? dayjs(initialValues.endDate) : null,
        into: intoPotId ?? HERE,
        newJarName: "",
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
              { label: "Money in", value: "in" },
              { label: "Money out", value: "out" },
            ]}
          />
        </Form.Item>
      )}

      <Form.Item
        className="entry-amount"
        name="amount"
        label="Amount"
        rules={[{ required: true, message: "Enter an amount" }]}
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

      {lockInto && intoPotId && (
        <p className="mb-4 text-sm font-semibold">
          {isIn ? "Into" : "Out of"} {intoName}
        </p>
      )}

      {showWhere && (
        <>
          <Form.Item name="into" label="Where">
            <Select
              size="large"
              options={[
                { value: HERE, label: currentJarName },
                ...subJars.map((child) => ({ value: child.id, label: child.name })),
                ...(canCreateJar && isIn ? [{ value: NEW_JAR, label: "New sub-jar" }] : []),
              ]}
            />
          </Form.Item>
          {into === NEW_JAR && (
            <Form.Item
              name="newJarName"
              label="Sub-jar name"
              rules={[{ required: true, message: "Enter a sub-jar name" }]}
            >
              <Input size="large" autoFocus placeholder="e.g. Rent" maxLength={100} />
            </Form.Item>
          )}
        </>
      )}

      {filingToJar && (
        <p className="mb-4 text-sm text-muted-foreground">
          {isIn
            ? `Moves money from ${currentJarName} into ${intoName === currentJarName ? "the new sub-jar" : intoName}. ${currentJarName}'s total balance stays the same.`
            : `Moves money back from ${intoName} into ${currentJarName}. ${currentJarName}'s total balance stays the same.`}
        </p>
      )}

      {filingToJar ? null : people.length === 0 ? (
        personRequired ? (
          <div
            className="mb-4 space-y-3 rounded-2xl p-3"
            style={{ background: "var(--color-secondary)" }}
          >
            <div className="text-sm font-semibold">Add someone first</div>
            <div className="text-sm text-muted-foreground">
              {isIn
                ? "Every deposit requires a person. No one is on this jar yet."
                : "Every expense requires a person. No one is on this jar yet."}
            </div>
            {onAddPerson && (
              <Button size="large" block icon={<UserPlus size={16} />} onClick={onAddPerson}>
                Add a person
              </Button>
            )}
          </div>
        ) : null
      ) : (
        <Form.Item
          name="personId"
          label={personRequired ? (isIn ? "From" : "For") : isIn ? "From (optional)" : "For (optional)"}
          rules={
            personRequired
              ? [{ required: true, message: isIn ? "Who is this from?" : "Who is this for?" }]
              : []
          }
        >
          <PersonPicks
            options={personOptions}
            label={isIn ? "From" : "For"}
            allowClear={!personRequired}
            onAdd={onAddPerson}
          />
        </Form.Item>
      )}

      <Form.Item
        name="entryDate"
        label={editRepeat ? "Next one on" : repeats ? "First one on" : "Date"}
        rules={[{ required: true, message: "Pick a date" }]}
      >
        <DatePicker
          size="large"
          format={DATE_FORMAT}
          allowClear={false}
          inputReadOnly
          style={{ width: "100%" }}
        />
      </Form.Item>

      <Form.Item name="note" label="Note (optional)">
        <Input size="large" placeholder="e.g. Cleaner payment" maxLength={200} />
      </Form.Item>

      {alreadyRepeating && (
        <div className="mb-4 text-sm text-muted-foreground">This one was added by a repeat.</div>
      )}

      {!filingToJar && (allowRecurring || editRepeat) && (
        <div
          className="mb-4 space-y-3 rounded-2xl p-3"
          style={{ background: "var(--color-secondary)" }}
        >
          {!editRepeat && (
            <Form.Item name="repeats" valuePropName="checked" noStyle>
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 font-semibold">
                    <Repeat size={15} />
                    This repeats
                  </div>
                  <div className="text-sm text-muted-foreground">
                    {initialValues
                      ? "This entry stays. Future ones repeat on this schedule."
                      : isIn
                        ? "Money that keeps coming in, like a salary."
                        : "A payment that keeps going out, like rent."}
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
          )}

          {(editRepeat || repeats) && (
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
                <DatePicker
                  size="large"
                  format={DATE_FORMAT}
                  inputReadOnly
                  style={{ width: "100%" }}
                />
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
          disabled={personRequired && people.length === 0 && !filingToJar}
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
