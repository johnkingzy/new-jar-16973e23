import { useEffect, useId, useRef, useState } from "react";
import { Button, Input, Typography } from "antd";
import { MailCheck } from "lucide-react";
import {
  resendCooldownRemaining,
  sendEmailCode,
  verifyEmailCode,
  watchForSession,
} from "@/hooks/use-auth";

type EmailCodeGateProps = {
  onVerified: (email: string) => void | Promise<void>;
  initialEmail?: string;
  sendLabel?: string;
  verifyLabel?: string;
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function EmailCodeGate({
  onVerified,
  initialEmail = "",
  sendLabel = "Send my code",
  verifyLabel = "Confirm",
}: EmailCodeGateProps) {
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const inFlight = useRef(false);
  const emailFieldId = useId();

  useEffect(() => {
    if (step !== "code") return;
    setCooldown(resendCooldownRemaining());
    const id = window.setInterval(() => {
      setCooldown(resendCooldownRemaining());
    }, 1000);
    return () => window.clearInterval(id);
  }, [step]);

  // The same email offers a link, and plenty of people will tap it instead of
  // typing six digits. When they do, carry on here rather than leaving this
  // waiting for a code that has already been spent.
  useEffect(() => {
    if (step !== "code") return;
    return watchForSession(email, () => {
      if (inFlight.current) return;
      inFlight.current = true;
      setBusy(true);
      setError(null);
      void Promise.resolve(onVerified(email))
        .catch((err: unknown) => {
          setError(err instanceof Error ? err.message : "Something went wrong.");
        })
        .finally(() => {
          inFlight.current = false;
          setBusy(false);
        });
    });
  }, [step, email, onVerified]);

  const send = async (target = email) => {
    const trimmed = target.trim().toLowerCase();
    if (!EMAIL_RE.test(trimmed)) {
      setError("That doesn't look like an email.");
      return;
    }
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const sentTo = await sendEmailCode(trimmed);
      setEmail(sentTo);
      setStep("code");
      setCode("");
      setCooldown(resendCooldownRemaining());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't send a code.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const verify = async (value = code) => {
    if (value.length < 6 || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await verifyEmailCode(email, value);
      await onVerified(email);
    } catch (err) {
      setError(err instanceof Error ? err.message : "That code didn't match.");
      setCode("");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  if (step === "code") {
    return (
      <div className="space-y-4">
        <div
          className="flex items-start gap-3 rounded-2xl px-3 py-2.5"
          style={{ background: "var(--color-secondary)" }}
        >
          <MailCheck size={16} className="mt-0.5 shrink-0" />
          <div className="min-w-0 space-y-1">
            <Typography.Paragraph type="secondary" className="mb-0 text-sm">
              Check <Typography.Text strong>{email}</Typography.Text>. Type the 6-digit code below,
              or tap the link in that email and we'll carry on from here.
            </Typography.Paragraph>
            <Button
              type="link"
              size="small"
              className="h-auto p-0"
              onClick={() => {
                setStep("email");
                setCode("");
                setError(null);
              }}
            >
              Wrong email
            </Button>
          </div>
        </div>

        <div className="flex justify-center">
          <Input.OTP
            length={6}
            value={code}
            autoFocus
            disabled={busy}
            size="large"
            formatter={(value) => value.replace(/\D/g, "")}
            onChange={(value) => {
              setCode(value);
              if (value.length === 6) void verify(value);
            }}
          />
        </div>

        {error && (
          <Typography.Text type="danger" className="block text-center text-sm">
            {error}
          </Typography.Text>
        )}

        <Button
          type="primary"
          size="large"
          block
          disabled={code.length < 6}
          loading={busy}
          onClick={() => void verify()}
        >
          {verifyLabel}
        </Button>

        <Button type="link" block disabled={busy || cooldown > 0} onClick={() => void send(email)}>
          {cooldown > 0 ? `Send a new code in ${cooldown}s` : "Send a new code"}
        </Button>
      </div>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
      className="space-y-3"
    >
      <div>
        <label htmlFor={emailFieldId} className="mb-2 block font-semibold">
          Email
        </label>
        <Input
          id={emailFieldId}
          type="email"
          inputMode="email"
          autoComplete="email"
          size="large"
          placeholder="you@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
      </div>
      {error && (
        <Typography.Text type="danger" className="block text-sm">
          {error}
        </Typography.Text>
      )}
      <Button
        type="primary"
        htmlType="submit"
        size="large"
        block
        loading={busy}
        disabled={!email.trim()}
      >
        {sendLabel}
      </Button>
      <Typography.Paragraph type="secondary" className="mb-0 text-center text-xs">
        No password. We email you a 6-digit code and a sign-in link. Use whichever is easier.
      </Typography.Paragraph>
    </form>
  );
}
