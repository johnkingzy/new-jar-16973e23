import { useState } from "react";
import { Check, Copy, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmailCodeGate } from "@/components/EmailCodeGate";
import { stashPendingClaim } from "@/hooks/use-auth";
import { roleBlurb, type ShareRole } from "@/lib/roles";
import { toast } from "sonner";

function jarUrl(token: string) {
  if (typeof window === "undefined") return `/p/${token}`;
  return `${window.location.origin}/p/${token}`;
}

async function copyJarLink(token: string) {
  const url = jarUrl(token);
  await navigator.clipboard.writeText(url);
  toast.success("Link copied. Put it somewhere you'll actually look.");
}

function CopyLinkButton({ token, className }: { token: string; className?: string }) {
  const [copied, setCopied] = useState(false);

  return (
    <Button
      type="button"
      variant="secondary"
      className={className}
      onClick={async () => {
        await copyJarLink(token);
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }}
    >
      {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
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
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onSkip();
      }}
    >
      <DialogContent className="glass-strong w-[calc(100vw-1.5rem)] max-w-md rounded-3xl border-0 sm:w-full">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl font-bold">Don't lose this jar</DialogTitle>
        </DialogHeader>
        {mode === "choose" ? (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              This link is how you get back in. Copy it somewhere safe, or add an email and you can
              keep the jar with that address.
            </p>
            <CopyLinkButton token={token} className="h-12 w-full rounded-2xl" />
            <Button
              type="button"
              className="btn-jar h-12 w-full"
              onClick={() => {
                stashPendingClaim(token);
                setMode("email");
              }}
            >
              <Mail className="h-4 w-4" />
              Use my email
            </Button>
            <button
              type="button"
              onClick={onSkip}
              className="w-full py-1 text-center text-sm font-semibold text-muted-foreground hover:text-foreground"
            >
              Skip for now
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              We'll email you a 6-digit code and a one-tap link. Type the code and we'll save this
              jar straight away, or tap the link and we'll ask you to confirm.
            </p>
            <EmailCodeGate
              sendLabel="Send my code"
              verifyLabel="Save this jar"
              onVerified={(email) => onLinked(email)}
            />
            <button
              type="button"
              onClick={() => setMode("choose")}
              className="w-full py-1 text-center text-sm font-semibold text-muted-foreground hover:text-foreground"
            >
              Back
            </button>
          </div>
        )}
      </DialogContent>
    </Dialog>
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
    <div className="mx-auto w-full min-w-0 max-w-6xl px-3 [padding-left:max(0.75rem,env(safe-area-inset-left))] [padding-right:max(0.75rem,env(safe-area-inset-right))] pt-3">
      <div className="glass-strong rounded-3xl px-4 py-3 sm:px-5">
        {emailOpen ? (
          <div className="space-y-3">
            <p className="text-sm font-semibold">Save this jar to an email</p>
            <p className="text-xs text-muted-foreground">{roleBlurb(role)}</p>
            <EmailCodeGate
              sendLabel="Send my code"
              verifyLabel="Save this jar"
              onVerified={async (email) => {
                await onLinked(email);
                setEmailOpen(false);
              }}
            />
            <button
              type="button"
              onClick={() => setEmailOpen(false)}
              className="text-xs font-bold text-muted-foreground"
            >
              Cancel
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-muted-foreground">
              {isOwner
                ? "This jar isn't saved to an email. Lose the link and it's gone."
                : "Save this jar to your email so you don't have to keep the link around."}
            </p>
            <div className="flex shrink-0 gap-2">
              <CopyLinkButton token={token} className="h-10 rounded-full px-4" />
              <Button
                type="button"
                className="btn-jar h-10 rounded-full px-4"
                onClick={() => {
                  stashPendingClaim(token);
                  setEmailOpen(true);
                }}
              >
                <Mail className="h-4 w-4" />
                Save to email
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
