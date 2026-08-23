import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { sendEmailCode, verifyEmailCode } from "@/hooks/use-auth";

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
  sendLabel = "Send a code",
  verifyLabel = "Confirm",
}: EmailCodeGateProps) {
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const emailFieldId = useId();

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
        <div className="space-y-1">
          <p className="text-sm text-muted-foreground">
            We sent a code to <span className="font-semibold text-foreground">{email}</span>.
          </p>
          <button
            type="button"
            className="text-xs font-bold text-primary"
            onClick={() => {
              setStep("email");
              setCode("");
              setError(null);
            }}
          >
            Wrong email
          </button>
        </div>
        <div className="flex justify-center">
          <InputOTP
            maxLength={6}
            value={code}
            onChange={(value) => {
              setCode(value);
              if (value.length === 6) void verify(value);
            }}
            disabled={busy}
            containerClassName="gap-2"
          >
            <InputOTPGroup className="gap-2">
              {Array.from({ length: 6 }, (_, i) => (
                <InputOTPSlot
                  key={i}
                  index={i}
                  className="h-12 w-10 rounded-xl border border-input bg-card text-lg font-bold first:rounded-xl last:rounded-xl first:border-l"
                />
              ))}
            </InputOTPGroup>
          </InputOTP>
        </div>
        {error && <p className="text-center text-sm font-semibold text-destructive">{error}</p>}
        <Button
          type="button"
          disabled={busy || code.length < 6}
          onClick={() => void verify()}
          className="btn-jar h-12 w-full"
        >
          {busy ? "Checking..." : verifyLabel}
        </Button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void send(email)}
          className="w-full text-center text-xs font-bold text-muted-foreground hover:text-foreground"
        >
          Send a new code
        </button>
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
      <div className="space-y-2">
        <Label htmlFor={emailFieldId} className="text-base font-semibold">
          Email
        </Label>
        <Input
          id={emailFieldId}
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="you@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="h-14 rounded-2xl text-lg"
          required
        />
      </div>
      {error && <p className="text-sm font-semibold text-destructive">{error}</p>}
      <Button type="submit" disabled={busy || !email.trim()} className="btn-jar h-12 w-full">
        {busy ? "Sending..." : sendLabel}
      </Button>
    </form>
  );
}
