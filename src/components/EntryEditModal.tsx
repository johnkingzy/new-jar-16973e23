import { Modal } from "antd";
import { EntryForm } from "@/components/EntryForm";
import type { EntryRecord } from "@/lib/jar-format";
import type { RecurrenceDraft } from "@/lib/jar-types";
import type { Person } from "@/lib/pot-types";

type EntryEdit = {
  id: string;
  direction?: "in" | "out" | undefined;
  amount?: number | undefined;
  personId?: string | null | undefined;
  entryDate?: string | undefined;
  note?: string | undefined;
  recurrence?: RecurrenceDraft | undefined;
};

/**
 * Editing one entry. Lives in its own component because both the activity list and
 * the upcoming list open it, and duplicating the form wiring in two sections is how
 * they end up behaving differently.
 */
export function EntryEditModal({
  entry,
  people,
  currencySymbol,
  personRequired = true,
  today,
  onClose,
  onSave,
}: {
  entry: EntryRecord | null;
  people: Person[];
  currencySymbol: string;
  personRequired?: boolean | undefined;
  today?: string | undefined;
  onClose: () => void;
  onSave: (values: EntryEdit) => void;
}) {
  return (
    <Modal
      open={entry !== null}
      onCancel={onClose}
      title="Edit entry"
      footer={null}
      centered
      destroyOnHidden
      width="min(480px, calc(100vw - 1.5rem))"
    >
      {entry && (
        <EntryForm
          key={entry.id}
          people={people}
          currencySymbol={currencySymbol}
          submitLabel="Save changes"
          defaultDirection={entry.direction}
          lockDirection
          allowRecurring={!entry.recurring_entry_id && !entry.transfer_pot_id}
          alreadyRepeating={Boolean(entry.recurring_entry_id)}
          personRequired={personRequired}
          today={today}
          onCancel={onClose}
          initialValues={{
            amount: entry.amount,
            personId: entry.person_id ?? undefined,
            entryDate: entry.entry_date,
            note: entry.note ?? "",
          }}
          onSubmit={(values) => onSave({ id: entry.id, ...values })}
        />
      )}
    </Modal>
  );
}
