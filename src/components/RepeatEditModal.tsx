import { Modal } from "antd";
import { EntryForm } from "@/components/EntryForm";
import type { RecurrenceFrequency } from "@/lib/recurrence";
import type { Person } from "@/lib/pot-types";

export type RepeatEditValues = {
  ruleId: string;
  direction: "in" | "out";
  amount: number;
  personId?: string | null | undefined;
  entryDate: string;
  note: string;
  frequency: RecurrenceFrequency;
  endDate?: string | undefined;
};

export function RepeatEditModal({
  open,
  ruleId,
  direction,
  amount,
  personId,
  nextDate,
  note,
  frequency,
  endDate,
  people,
  currencySymbol,
  personRequired = true,
  today,
  onClose,
  onSave,
}: {
  open: boolean;
  ruleId: string;
  direction: "in" | "out";
  amount: number;
  personId: string | null;
  nextDate: string;
  note: string | null;
  frequency: RecurrenceFrequency;
  endDate: string | null;
  people: Person[];
  currencySymbol: string;
  personRequired?: boolean | undefined;
  today?: string | undefined;
  onClose: () => void;
  onSave: (values: RepeatEditValues) => void;
}) {
  return (
    <Modal
      open={open}
      onCancel={onClose}
      title="Edit repeat"
      footer={null}
      centered
      destroyOnHidden
      width="min(480px, calc(100vw - 1.5rem))"
    >
      <EntryForm
        key={ruleId}
        people={people}
        currencySymbol={currencySymbol}
        submitLabel="Save repeat"
        defaultDirection={direction}
        lockDirection
        editRepeat
        personRequired={personRequired}
        today={today}
        onCancel={onClose}
        initialValues={{
          amount,
          personId: personId ?? undefined,
          entryDate: nextDate,
          note: note ?? "",
          frequency,
          endDate,
        }}
        onSubmit={(values) =>
          onSave({
            ruleId,
            direction: values.direction,
            amount: values.amount,
            personId: values.personId ?? null,
            entryDate: values.entryDate,
            note: values.note ?? "",
            frequency: values.recurrence?.frequency ?? frequency,
            ...(values.recurrence?.endDate ? { endDate: values.recurrence.endDate } : {}),
          })
        }
      />
    </Modal>
  );
}
