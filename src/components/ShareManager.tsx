import { useState } from "react";
import { Button, Card, Form, Input, Radio, Space, Tag, Typography } from "antd";
import { Check, Copy, Eye, PencilLine, Share2, UserCheck } from "lucide-react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { useNotify } from "@/hooks/use-notify";
import type { ShareLinkDraft, ShareLinkSummary } from "@/lib/jar-types";
import type { Person } from "@/lib/pots.server";
import { ROLE_LABEL, type ShareRole } from "@/lib/roles";

/** Owner is deliberately absent: it isn't offered when creating a share link. */
const ROLE_OPTIONS: { value: ShareRole; title: string; blurb: string; icon: React.ReactNode }[] = [
  {
    value: "viewer",
    title: "Just look",
    blurb: "Sees balance and history. No buttons.",
    icon: <Eye size={16} />,
  },
  {
    value: "editor",
    title: "Add and edit",
    blurb: "The everyday collaborator.",
    icon: <PencilLine size={16} />,
  },
  {
    value: "scoped_editor",
    title: "Only entries for…",
    blurb: "Limited to the people you pick.",
    icon: <UserCheck size={16} />,
  },
];

interface ShareManagerProps {
  links: ShareLinkSummary[];
  people: Person[];
  potToken: string;
  onCreate: (link: ShareLinkDraft) => void;
  onRevoke: (id: string) => void;
}

export function ShareManager({ links, people, potToken, onCreate, onRevoke }: ShareManagerProps) {
  const notify = useNotify();
  const [form] = Form.useForm<{ label: string; role: ShareRole }>();
  const role = Form.useWatch("role", form) ?? "viewer";
  const [allowedPersonIds, setAllowedPersonIds] = useState<string[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<ShareLinkSummary | null>(null);
  const baseUrl = typeof window !== "undefined" ? window.location.origin : "";

  const copy = async (id: string, url: string) => {
    await navigator.clipboard.writeText(url);
    setCopiedId(id);
    notify.ok("Link copied");
    setTimeout(() => setCopiedId((c) => (c === id ? null : c)), 1800);
  };

  const live = links.filter((l) => !l.revoked);

  return (
    <div className="space-y-5">
      <Card size="small">
        <Form
          form={form}
          layout="vertical"
          requiredMark={false}
          initialValues={{ label: "", role: "viewer" as ShareRole }}
          onFinish={(values) => {
            const label = values.label.trim();
            if (!label) return;
            onCreate({
              label,
              role: values.role,
              allowedPersonIds: values.role === "scoped_editor" ? allowedPersonIds : undefined,
            });
            form.resetFields();
            setAllowedPersonIds([]);
          }}
        >
          <Form.Item
            name="label"
            label="Who's this for?"
            rules={[{ required: true, message: "A name for the link" }]}
          >
            <Input size="large" placeholder="e.g. Sam" />
          </Form.Item>

          <Form.Item name="role" label="They can…">
            <Radio.Group className="w-full">
              <Space direction="vertical" className="w-full">
                {ROLE_OPTIONS.map((opt) => (
                  <Radio
                    key={opt.value}
                    value={opt.value}
                    className="w-full rounded-2xl px-3 py-2"
                    style={{ background: "var(--color-card)" }}
                  >
                    <span className="flex items-start gap-3">
                      <span className="mt-0.5">{opt.icon}</span>
                      <span>
                        <span className="block font-semibold">{opt.title}</span>
                        <Typography.Text type="secondary" className="text-xs">
                          {opt.blurb}
                        </Typography.Text>
                      </span>
                    </span>
                  </Radio>
                ))}
              </Space>
            </Radio.Group>
          </Form.Item>

          {role === "scoped_editor" && (
            <div
              className="mb-4 space-y-2 rounded-2xl p-3"
              style={{ background: "var(--color-secondary)" }}
            >
              <Typography.Text
                type="secondary"
                className="text-xs font-bold uppercase tracking-widest"
              >
                Can log entries for
              </Typography.Text>
              <div className="flex flex-wrap gap-2">
                {people.map((p) => {
                  const on = allowedPersonIds.includes(p.id);
                  return (
                    <Tag.CheckableTag
                      key={p.id}
                      checked={on}
                      onChange={() =>
                        setAllowedPersonIds((prev) =>
                          on ? prev.filter((id) => id !== p.id) : [...prev, p.id],
                        )
                      }
                    >
                      {p.name}
                    </Tag.CheckableTag>
                  );
                })}
                {people.length === 0 && (
                  <Typography.Text type="secondary" className="text-xs">
                    Add people first.
                  </Typography.Text>
                )}
              </div>
            </div>
          )}

          <Button type="primary" htmlType="submit" size="large" block icon={<Share2 size={16} />}>
            Create link
          </Button>
        </Form>
      </Card>

      <div className="space-y-3">
        {live.map((l) => {
          const url = `${baseUrl}/p/${potToken}?link=${l.id}`;
          return (
            <Card key={l.id} size="small">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <Typography.Text strong className="block truncate">
                    {l.label ?? "Link"}
                  </Typography.Text>
                  <Typography.Text type="secondary" className="text-xs">
                    {ROLE_LABEL[l.role]}
                  </Typography.Text>
                </div>
                <Button type="link" danger onClick={() => setRevoking(l)}>
                  Revoke
                </Button>
              </div>
              <div
                className="mt-3 flex items-center gap-2 rounded-2xl px-3 py-2"
                style={{ background: "var(--color-secondary)" }}
              >
                <Typography.Text type="secondary" className="min-w-0 truncate text-xs">
                  {url}
                </Typography.Text>
                <Button
                  type="text"
                  shape="circle"
                  aria-label="Copy link"
                  onClick={() => void copy(l.id, url)}
                  icon={copiedId === l.id ? <Check size={16} /> : <Copy size={16} />}
                />
              </div>
            </Card>
          );
        })}
      </div>

      <ConfirmDialog
        open={revoking !== null}
        onOpenChange={(open) => !open && setRevoking(null)}
        title={
          revoking ? `Revoke the link for ${revoking.label ?? "this person"}?` : "Revoke this link?"
        }
        description="They keep whatever they already did. The link itself stops working."
        confirmLabel="Revoke it"
        destructive
        onConfirm={() => {
          if (!revoking) return;
          onRevoke(revoking.id);
          setRevoking(null);
        }}
      />
    </div>
  );
}
