import { useState } from "react";
import { Button, Modal } from "antd";
import { Check, Copy } from "lucide-react";
import { EmailCodeGate } from "@/components/EmailCodeGate";
import { useNotify } from "@/hooks/use-notify";
import { stashPendingClaim } from "@/hooks/use-auth";
import { roleBlurb, type ShareRole } from "@/lib/roles";

function jarUrl(token: string) {
  if (typeof window === "undefined") return `/p/${token}`;
  return `${window.location.origin}/p/${token}`;
}

function CopyLinkButton({ token, block = false }: { token: string; block?: boolean }) {
  const notify = useNotify();
  const [copied, setCopied] = useState(false);

  return (
    <Button
      size="large"
      block={block}
      icon={copied ? <Check size={16} /> : <Copy size={16} />}
      onClick={async () => {
        await navigator.clipboard.writeText(jarUrl(token));
        notify.ok("Link copied. Put it somewhere you'll actually look.");
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }}
    >
      {copied ? "Copied" : "Copy link"}
    </Button>
  );
}

export function KeepJarDialog({
  open,
  token,
  onSkip,
  onLinked,
}: {
  open: boolean;
  token: string;
  onSkip: () => void;
  onLinked: (email: string) => void | Promise<void>;
}) {
  const [mode, setMode] = useState<"choose" | "email">("choose");

  return (
    <Modal
      open={open}
      onCancel={onSkip}
      title="Don't lose this jar"
      footer={null}
      centered
      destroyOnHidden
      width="min(420px, calc(100vw - 1.5rem))"
      afterOpenChange={(next) => {
        if (!next) setMode("choose");
      }}
    >
      {mode === "choose" ? (
        <div className="keep-dialog">
          <p className="jar-empty">
            This link is how you get back in. Copy it somewhere safe, or add an email and you can
            keep the jar with that address.
          </p>
          <CopyLinkButton token={token} block />
          <Button
            type="primary"
            size="large"
            block
            onClick={() => {
              stashPendingClaim(token);
              setMode("email");
            }}
          >
            Use my email
          </Button>
          <Button type="link" block onClick={onSkip}>
            Skip for now
          </Button>
        </div>
      ) : (
        <div className="keep-dialog">
          <p className="jar-empty">
            Add your email and this jar gets saved to it. Come back any time by signing in with that
            address.
          </p>
          <EmailCodeGate sendLabel="Email me a sign-in link" onVerified={(email) => onLinked(email)} />
          <Button type="link" block onClick={() => setMode("choose")}>
            Back
          </Button>
        </div>
      )}
    </Modal>
  );
}

export function SaveJarBanner({
  token,
  role,
  onLinked,
}: {
  token: string;
  role: ShareRole;
  onLinked: (email: string) => void | Promise<void>;
}) {
  const [emailOpen, setEmailOpen] = useState(false);
  const isOwner = role === "owner";

  return (
    <div className="keep-strip">
      {emailOpen ? (
        <div className="keep-dialog">
          <p className="keep-title">Save this jar to an email</p>
          <p className="jar-empty">{roleBlurb(role)}</p>
          <EmailCodeGate
            sendLabel="Email me a sign-in link"
            onVerified={async (email) => {
              await onLinked(email);
              setEmailOpen(false);
            }}
          />
          <Button type="link" className="h-auto p-0" onClick={() => setEmailOpen(false)}>
            Cancel
          </Button>
        </div>
      ) : (
        <>
          <p className="jar-empty">
            {isOwner
              ? "This jar isn't saved to an email. Lose the link and it's gone."
              : "Save this jar to your email so you don't have to keep the link around."}
          </p>
          <div className="keep-actions">
            <CopyLinkButton token={token} />
            <Button
              type="primary"
              size="large"
              onClick={() => {
                stashPendingClaim(token);
                setEmailOpen(true);
              }}
            >
              Save to email
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
