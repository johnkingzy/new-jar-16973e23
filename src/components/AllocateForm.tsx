import dayjs, { type Dayjs } from "dayjs";
import { Button, DatePicker, Form, Input, InputNumber, Select, Typography } from "antd";
import { formatCurrency, todayISO } from "@/lib/jar-format";
import type { PotNode } from "@/lib/jar-types";

type FormShape = {
  toPotId: string;
  amount: number | null;
  entryDate: Dayjs;
  note?: string;
};

interface AllocateFormProps {
  children: PotNode[];
  defaultToPotId?: string | undefined;
  currencySymbol: string;
  available: number;
  pending: boolean;
  onCancel: () => void;
  onSubmit: (values: { toPotId: string; amount: number; entryDate: string; note?: string }) => void;
}

export function AllocateForm({
  children,
  defaultToPotId,
  currencySymbol,
  available,
  pending,
  onCancel,
  onSubmit,
}: AllocateFormProps) {
  const [form] = Form.useForm<FormShape>();

  return (
    <Form<FormShape>
      form={form}
      layout="vertical"
      requiredMark={false}
      initialValues={{
        toPotId: defaultToPotId ?? children[0]?.id,
        amount: null,
        entryDate: dayjs(todayISO()),
        note: "",
      }}
      onFinish={(values) => {
        if (values.amount == null || values.amount <= 0 || pending) return;
        const note = values.note?.trim();
        onSubmit({
          toPotId: values.toPotId,
          amount: values.amount,
          entryDate: values.entryDate.format("YYYY-MM-DD"),
          ...(note ? { note } : {}),
        });
      }}
    >
      <Typography.Paragraph type="secondary">
        {formatCurrency(currencySymbol, available)} sitting in this jar right now.
      </Typography.Paragraph>

      <Form.Item
        name="toPotId"
        label="Into"
        rules={[{ required: true, message: "Pick a sub-jar" }]}
      >
        <Select
          size="large"
          options={children.map((child) => ({ label: child.name, value: child.id }))}
        />
      </Form.Item>

      <Form.Item name="amount" label="Amount" rules={[{ required: true, message: "How much?" }]}>
        <InputNumber<number>
          size="large"
          min={0.01}
          step={0.01}
          precision={2}
          autoFocus
          placeholder="0.00"
          prefix={<span style={{ fontWeight: 700 }}>{currencySymbol}</span>}
          style={{ width: "100%", fontWeight: 700 }}
        />
      </Form.Item>

      <Form.Item name="entryDate" label="Date" rules={[{ required: true, message: "Pick a date" }]}>
        <DatePicker
          size="large"
          format="YYYY-MM-DD"
          allowClear={false}
          inputReadOnly
          style={{ width: "100%" }}
        />
      </Form.Item>

      <Form.Item name="note" label="Note (optional)">
        <Input size="large" maxLength={200} />
      </Form.Item>

      <div className="flex gap-2">
        <Button size="large" onClick={onCancel} block>
          Cancel
        </Button>
        <Button size="large" type="primary" htmlType="submit" loading={pending} block>
          Move money
        </Button>
      </div>
    </Form>
  );
}
