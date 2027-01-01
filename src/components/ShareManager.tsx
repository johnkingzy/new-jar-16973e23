import { useState } from "react";
import { Button, Form, Input } from "antd";
import type { ShareLinkDraft, ShareLinkSummary } from "@/lib/jar-types";
import type { Person } from "@/lib/pot-types";
import { ROLE_LABEL, type ShareRole } from "@/lib/roles";

/** Owner is deliberately absent: it isn't offered when creating a share link. */
const ROLE_OPTIONS: { value: ShareRole; title: string; blurb: string }[] = [
  {
    value: "viewer",
    title: "View only",
    blurb: "Can see the balance and Activity, but can't make changes.",
  },
  {
    value: "editor",
    title: "Add and edit",
    blurb: "Can add money, log expenses, and edit entries.",
  },
  {
    value: "scoped_editor",
    title: "Only entries for…",
    blurb: "Can add and edit entries only for the people you pick.",
  },
];

function RolePicks({
  value,
  onChange,
}: {
  value?: ShareRole;
  onChange?: (value: ShareRole) => void;
}) {
  return (
    <div className="role-picks" role="radiogroup" aria-label="They can">
      {ROLE_OPTIONS.map((opt) => (
        <button
          key={opt.value}
          type="button"
          role="radio"
          aria-checked={value === opt.value}
          className="role-pick"
          data-on={value === opt.value}
          onClick={() => onChange?.(opt.value)}
        >
          <span>{opt.title}</span>
          <small>{opt.blurb}</small>
        </button>
      ))}
    </div>
  );
}

interface ShareManagerProps {
  links: ShareLinkSummary[];
  people: Person[];
  onCreate: (link: ShareLinkDraft) => void;
  onRevoke: (id: string) => void;
}

export function ShareManager({ links, people, onCreate, onRevoke }: ShareManagerProps) {
  const [form] = Form.useForm<{ label: string; role: ShareRole }>();
  const role = Form.useWatch("role", form) ?? "viewer";
  const [allowedPersonIds, setAllowedPersonIds] = useState<string[]>([]);
  const [revoking, setRevoking] = useState<ShareLinkSummary | null>(null);

  const live = links.filter((l) => !l.revoked && l.role !== "owner");
  const scopedEmpty = role === "scoped_editor" && allowedPersonIds.length === 0;

  return (
    <div className="people-page">
      <Form
        form={form}
        layout="vertical"
        requiredMark={false}
        initialValues={{ label: "", role: "viewer" as ShareRole }}
        onFinish={(values) => {
          const label = values.label.trim();
          if (!label) return;
          if (values.role === "scoped_editor" && allowedPersonIds.length === 0) return;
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
          <Input size="large" autoFocus placeholder="Sam" />
        </Form.Item>

        <Form.Item name="role" label="They can">
          <RolePicks />
        </Form.Item>

        {role === "scoped_editor" && (
          <div className="share-scope">
            <p className="jar-next-kicker">Can log entries for</p>
            {people.length === 0 ? (
              <p className="jar-empty">Add people first.</p>
            ) : (
              <div className="person-picks" role="group" aria-label="Can log entries for">
                {people.map((p) => {
                  const on = allowedPersonIds.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      className="person-pick"
                      aria-pressed={on}
                      data-on={on}
                      onClick={() =>
                        setAllowedPersonIds((prev) =>
                          on ? prev.filter((id) => id !== p.id) : [...prev, p.id],
                        )
                      }
                    >
                      {p.name}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <Button type="primary" htmlType="submit" size="large" disabled={scopedEmpty}>
          Create link
        </Button>
      </Form>

      {live.length === 0 ? (
        <p className="jar-empty mt-8">
          No share links yet. Anyone with a link opens this jar with the permissions you choose.
        </p>
      ) : (
        <>
          <p className="jar-empty mt-8">
            The link is copied to your clipboard when you create it and isn't shown again. Revoke a
            link here to stop it from working.
          </p>
          <ul className="paper-list">
            {live.map((l) => (
              <li key={l.id} className="people-row">
                <div className="min-w-0 flex-1">
                  <div className="paper-row-name">{l.label ?? "Link"}</div>
                  <div className="paper-row-meta">
                    {ROLE_LABEL[l.role]}
                    {l.role === "scoped_editor" && l.allowed_person_ids.length > 0
                      ? ` · ${l.allowed_person_ids.length} ${
                          l.allowed_person_ids.length === 1 ? "person" : "people"
                        }`
                      : ""}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {revoking?.id === l.id ? (
                    <>
                      <Button
                        size="small"
                        danger
                        type="primary"
                        onClick={() => {
                          onRevoke(l.id);
                          setRevoking(null);
                        }}
                      >
                        Confirm revoke
                      </Button>
                      <Button size="small" onClick={() => setRevoking(null)}>
                        Cancel
                      </Button>
                    </>
                  ) : (
                    <Button type="text" danger onClick={() => setRevoking(l)}>
                      Revoke
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
