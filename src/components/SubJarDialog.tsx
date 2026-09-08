import { useEffect, useState } from "react";
import { Button, Form, Input, Modal, Select, Spin, Tabs, Typography } from "antd";
import { Check, Link2, Plus } from "lucide-react";
import { CURRENCIES } from "@/lib/currencies";
import type { LinkableJar } from "@/lib/jar-types";

export type SubJarCreateValues = { name: string; currency: string; currencySymbol: string };

interface SubJarDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The jar the sub-jar will live in. Its currency is the default. */
  parentName: string;
  defaultCurrency: string;
  creating: boolean;
  linking: boolean;
  /** Jars on this account that could be moved in here. */
  linkable: LinkableJar[];
  linkableLoading: boolean;
  /** Without an account there's nothing to list, so say so instead of an empty box. */
  signedIn: boolean;
  onCreate: (values: SubJarCreateValues) => void;
  onLink: (potId: string) => void;
}

export function SubJarDialog({
  open,
  onOpenChange,
  parentName,
  defaultCurrency,
  creating,
  linking,
  linkable,
  linkableLoading,
  signedIn,
  onCreate,
  onLink,
}: SubJarDialogProps) {
  const [form] = Form.useForm<{ name: string; currency: string }>();
  const [picked, setPicked] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    form.resetFields();
    form.setFieldsValue({ name: "", currency: defaultCurrency });
    setPicked(null);
  }, [open, defaultCurrency, form]);

  return (
    <Modal
      open={open}
      onCancel={() => onOpenChange(false)}
      title={`Add a sub-jar to ${parentName}`}
      footer={null}
      centered
      destroyOnHidden
      width="min(480px, calc(100vw - 1.5rem))"
    >
      <Typography.Paragraph type="secondary">
        Start a fresh jar, or move one of your own jars in here.
      </Typography.Paragraph>

      <Tabs
        items={[
          {
            key: "new",
            label: "New jar",
            children: (
              <Form
                form={form}
                layout="vertical"
                requiredMark={false}
                onFinish={(values) => {
                  const trimmed = values.name.trim();
                  if (!trimmed || creating) return;
                  const selected =
                    CURRENCIES.find((c) => c.code === values.currency) ?? CURRENCIES[0]!;
                  onCreate({
                    name: trimmed,
                    currency: selected.code,
                    currencySymbol: selected.symbol,
                  });
                }}
              >
                <Form.Item
                  name="name"
                  label="What are you setting money aside for?"
                  rules={[{ required: true, message: "Give it a name" }]}
                >
                  <Input size="large" autoFocus placeholder="e.g. Car insurance" />
                </Form.Item>
                <Form.Item name="currency" label="Currency">
                  <Select
                    size="large"
                    options={CURRENCIES.map((c) => ({
                      label: `${c.code} (${c.symbol})`,
                      value: c.code,
                    }))}
                  />
                </Form.Item>
                <Button
                  type="primary"
                  htmlType="submit"
                  size="large"
                  block
                  loading={creating}
                  icon={<Plus size={16} />}
                >
                  Create sub-jar
                </Button>
              </Form>
            ),
          },
          {
            key: "link",
            label: "One of mine",
            children: !signedIn ? (
              <Typography.Paragraph type="secondary">
                Save this jar to your email first. Once your jars are on an account, you can move
                any of them in here without hunting down its link.
              </Typography.Paragraph>
            ) : linkableLoading ? (
              <div className="flex items-center gap-3 py-6">
                <Spin size="small" />
                <Typography.Text type="secondary">Looking through your jars...</Typography.Text>
              </div>
            ) : linkable.length === 0 ? (
              <Typography.Paragraph type="secondary">
                No other jars of yours are free to move. A jar has to be saved to this account,
                owned by you, and not already inside another jar.
              </Typography.Paragraph>
            ) : (
              <div className="space-y-4">
                <Typography.Text strong>Which jar?</Typography.Text>
                <div className="max-h-64 space-y-2 overflow-y-auto">
                  {linkable.map((jar) => {
                    const isPicked = picked === jar.id;
                    return (
                      <button
                        key={jar.id}
                        type="button"
                        onClick={() => setPicked(jar.id)}
                        className="flex w-full min-w-0 items-center gap-3 rounded-2xl px-3 py-2.5 text-left"
                        style={{
                          background: "var(--color-card)",
                          outline: isPicked
                            ? "2px solid var(--color-primary)"
                            : "1px solid var(--color-border)",
                        }}
                      >
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-accent text-base">
                          🫙
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold leading-tight">
                            {jar.name}
                          </span>
                          <span className="block text-[11px] font-semibold uppercase tracking-wider opacity-70">
                            {jar.currency}
                          </span>
                        </span>
                        {isPicked && <Check size={16} />}
                      </button>
                    );
                  })}
                </div>
                <Typography.Paragraph type="secondary" className="text-xs">
                  It keeps its own entries, people and links. It just moves inside {parentName}. You
                  can take it back out at any time.
                </Typography.Paragraph>
                <Button
                  type="primary"
                  size="large"
                  block
                  disabled={!picked}
                  loading={linking}
                  icon={<Link2 size={16} />}
                  onClick={() => picked && onLink(picked)}
                >
                  Move it in here
                </Button>
              </div>
            ),
          },
        ]}
      />
    </Modal>
  );
}
